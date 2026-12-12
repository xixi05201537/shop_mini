/**
 * WXML -> HTML 静态渲染器（供视觉预览用）。
 *
 * 不做粘性正则替换，而是把 WXML 解析成树，再在树上求值：
 * 这样嵌套的 wx:for / wx:if 才能正确处理。
 */

const VOID_TAGS = new Set(['input', 'img', 'br', 'hr', 'image']);

const TAG_MAP = {
  view: 'div',
  text: 'span',
  'scroll-view': 'div',
  image: 'img',
  block: null, // 透明容器
  navigator: 'a',
  button: 'button',
  label: 'label',
  form: 'form',
  picker: 'div',
  switch: 'span',
  slot: null,
  'nav-bar': 'div',
};

/** 把 WXML 解析成节点树 */
function parse(src) {
  const str = src.replace(/<!--[\s\S]*?-->/g, '');
  const root = { type: 'root', children: [] };
  const stack = [root];
  let i = 0;

  while (i < str.length) {
    const lt = str.indexOf('<', i);
    if (lt < 0) {
      pushText(stack, str.slice(i));
      break;
    }
    if (lt > i) pushText(stack, str.slice(i, lt));

    // 结束标签
    if (str[lt + 1] === '/') {
      const gt = str.indexOf('>', lt);
      const name = str.slice(lt + 2, gt).trim();
      // 弹栈到匹配的标签
      for (let s = stack.length - 1; s > 0; s -= 1) {
        if (stack[s].name === name) {
          stack.length = s;
          break;
        }
      }
      i = gt + 1;
      continue;
    }

    // 开始标签
    const gt = findTagEnd(str, lt);
    if (gt < 0) {
      pushText(stack, str.slice(lt));
      break;
    }
    const raw = str.slice(lt + 1, gt);
    const selfClosing = raw.trimEnd().endsWith('/');
    const body = selfClosing ? raw.trimEnd().slice(0, -1) : raw;
    const nameMatch = /^([\w-]+)/.exec(body.trim());
    if (!nameMatch) {
      pushText(stack, '<' + raw + '>');
      i = gt + 1;
      continue;
    }
    const name = nameMatch[1];
    const node = {
      type: 'element',
      name,
      attrs: parseAttrs(body.slice(name.length)),
      children: [],
    };
    stack[stack.length - 1].children.push(node);

    if (!selfClosing && !VOID_TAGS.has(name)) {
      stack.push(node);
    }
    i = gt + 1;
  }

  return root;
}

function findTagEnd(str, start) {
  let quote = null;
  for (let i = start + 1; i < str.length; i += 1) {
    const ch = str[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '>') return i;
  }
  return -1;
}

function parseAttrs(raw) {
  const attrs = {};
  const re = /([\w:-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'))?/g;
  let m;
  while ((m = re.exec(raw))) {
    attrs[m[1]] = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : 'true';
  }
  return attrs;
}

function pushText(stack, text) {
  if (!text.trim()) {
    if (text) stack[stack.length - 1].children.push({ type: 'text', value: text });
    return;
  }
  stack[stack.length - 1].children.push({ type: 'text', value: text });
}

/** 在给定作用域里求值 {{ }} 或返回字面量 */
function evalExpr(expr, scope) {
  if (expr === undefined || expr === null) return undefined;
  let code = String(expr).trim();
  const isTemplate = /\{\{([\s\S]+?)\}\}/.exec(code);
  if (!isTemplate) return code;

  // 整段是单个 {{...}}
  const single = /^\{\{([\s\S]+)\}\}$/.exec(code);
  if (single) return evalCode(single[1], scope);

  // 混合文本："badge-{{x}}" / "{{a}} · {{b}}"
  return code.replace(/\{\{([\s\S]+?)\}\}/g, (_, e) => {
    const v = evalCode(e, scope);
    return v === undefined || v === null ? '' : String(v);
  });
}

function evalCode(code, scope) {
  const expr = code.trim();
  if (!expr) return '';
  if (/^'[^']*'$/.test(expr) || /^"[^"]*"$/.test(expr)) return expr.slice(1, -1);
  if (expr === 'true') return true;
  if (expr === 'false') return false;
  if (expr === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);

  try {
    // 用 Proxy 保证 with 里访问任意字段都不抛 ReferenceError
    const proxy = new Proxy(scope, {
      has: () => true,
      get: (target, key) => (key === Symbol.unscopables ? undefined : target[key]),
    });
    // eslint-disable-next-line no-new-func
    const fn = new Function('__scope', 'with (__scope) { return (' + expr + '); }');
    return fn(proxy);
  } catch (e) {
    return '';
  }
}

function scopeWith(scope, extra) {
  const next = Object.create(scope);
  Object.keys(extra).forEach((k) => {
    next[k] = extra[k];
  });
  return next;
}

/** 递归渲染节点树 */
function renderNodes(nodes, scope) {
  let out = '';
  let pendingElse = null; // 'if' | 'elif'，用于 wx:else

  nodes.forEach((node) => {
    if (node.type === 'text') {
      out += interpolateText(node.value, scope);
      return;
    }
    if (node.type !== 'element') return;

    const attrs = node.attrs;

    // ---- 条件渲染 ----
    const ifExpr = attrs['wx:if'];
    const elifExpr = attrs['wx:elif'];
    const hasElse = 'wx:else' in attrs;

    if (ifExpr !== undefined) {
      const cond = truthy(evalExpr(ifExpr, scope));
      pendingElse = cond ? 'done' : 'if';
      if (cond) out += renderElement(node, scope);
      return;
    }
    if (elifExpr !== undefined) {
      if (pendingElse === 'done') return;
      const cond = truthy(evalExpr(elifExpr, scope));
      if (cond) {
        pendingElse = 'done';
        out += renderElement(node, scope);
      } else {
        pendingElse = 'elif';
      }
      return;
    }
    if (hasElse) {
      const shouldRender = pendingElse !== 'done';
      pendingElse = null;
      if (shouldRender) out += renderElement(node, scope);
      return;
    }
    pendingElse = null;

    // ---- 列表渲染 ----
    if (attrs['wx:for'] !== undefined) {
      out += renderFor(node, scope);
      return;
    }

    out += renderElement(node, scope);
  });

  return out;
}

function renderFor(node, scope) {
  const list = evalExpr(node.attrs['wx:for'], scope) || [];
  const itemName = node.attrs['wx:for-item'] || 'item';
  const indexName = node.attrs['wx:for-index'] || 'index';
  if (!Array.isArray(list)) return '';

  return list
    .map((item, index) => {
      const childScope = scopeWith(scope, { [itemName]: item, [indexName]: index });
      // 副本去掉 wx:for，避免重复展开
      const clone = {
        type: 'element',
        name: node.name,
        attrs: Object.assign({}, node.attrs),
        children: node.children,
      };
      delete clone.attrs['wx:for'];
      delete clone.attrs['wx:for-item'];
      delete clone.attrs['wx:for-index'];
      delete clone.attrs['wx:key'];
      return renderElement(clone, childScope);
    })
    .join('');
}

function renderElement(node, scope) {
  const { name, attrs } = node;
  const htmlTag = TAG_MAP[name];
  const inner = renderNodes(node.children, scope);

  // block / slot 只是容器
  if (htmlTag === null) return inner;

  const mapped = htmlTag || name;

  if (mapped === 'img') {
    const src = evalExpr(attrs.src, scope) || '';
    return '<img class="' + (attrs.class || '') + '" src="' + src + '" alt="">';
  }
  if (mapped === 'input') {
    const value = evalExpr(attrs.value, scope);
    const placeholder = evalExpr(attrs.placeholder, scope) || '';
    const type = attrs.type === 'number' || attrs.type === 'digit' ? 'text' : 'text';
    return (
      '<input class="' + (attrs.class || '') + '" type="' + type + '" value="' +
      escapeAttr(value === undefined ? '' : String(value)) + '" placeholder="' +
      escapeAttr(placeholder) + '">'
    );
  }
  if (mapped === 'textarea') {
    const value = evalExpr(attrs.value, scope);
    const placeholder = evalExpr(attrs.placeholder, scope) || '';
    return (
      '<textarea class="' + (attrs.class || '') + '" placeholder="' +
      escapeAttr(placeholder) + '">' + escapeHtml(value === undefined ? '' : String(value)) + '</textarea>'
    );
  }
  if (name === 'switch') {
    return '<span class="fake-switch"></span>';
  }
  if (name === 'switch' || name === 'picker') {
    return '<div class="' + (attrs.class || '') + '">' + inner + '</div>';
  }
  if (name === 'nav-bar') {
    return renderNavBar(attrs, inner, scope);
  }

  const cls = evalExpr(attrs.class, scope);
  const style = evalExpr(attrs.style, scope);
  let attrStr = '';
  if (cls) attrStr += ' class="' + escapeAttr(String(cls)) + '"';
  if (style) attrStr += ' style="' + escapeAttr(String(style)) + '"';
  if (attrs.id) attrStr += ' id="' + escapeAttr(attrs.id) + '"';

  return '<' + mapped + attrStr + '>' + inner + '</' + mapped + '>';
}

/* nav-bar 组件模板在渲染器里内联，避免依赖组件运行时 */
let navTemplate = null;
function setNavTemplate(tpl) {
  navTemplate = tpl;
}

function renderNavBar(attrs, slotContent, scope) {
  const title = evalExpr(attrs.title, scope) || '';
  const subtitle = evalExpr(attrs.subtitle, scope) || '';
  const backAttr = attrs.back;
  const showBack = !(backAttr === 'false' || backAttr === '{{false}}' || backAttr === false);
  const statusBarHeight = 47;
  const navBarHeight = 44;

  const backHtml = showBack
    ? '<div class="nav-side nav-left" style="height:44px"><div class="chev"></div></div>'
    : '<div class="nav-side"></div>';

  return (
    '<div class="nav" style="padding-top:' + statusBarHeight + 'px;position:relative">' +
    '<div class="nav-inner" style="height:' + navBarHeight + 'px">' +
    backHtml +
    '<div class="nav-title">' +
    '<span class="nav-title-text">' + escapeHtml(String(title)) + '</span>' +
    (subtitle ? '<span class="nav-subtitle">' + escapeHtml(String(subtitle)) + '</span>' : '') +
    '</div>' +
    '<div class="nav-side nav-right">' + (slotContent || '') + '</div>' +
    '</div></div>'
  );
}

function interpolateText(text, scope) {
  return escapeHtml(
    text.replace(/\{\{([\s\S]+?)\}\}/g, (_, e) => {
      const v = evalCode(e, scope);
      return v === undefined || v === null ? '' : String(v);
    })
  );
}

function truthy(v) {
  return !(v === undefined || v === null || v === false || v === '' || v === 0);
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

function render(wxml, data) {
  const tree = parse(wxml);
  // 顶层数据用 Proxy 包一层，未定义字段返回 undefined 而不是抛错
  return renderNodes(tree.children, data);
}

module.exports = { render, parse, evalExpr };
