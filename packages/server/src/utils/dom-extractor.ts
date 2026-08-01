export interface ParsedTag {
  tagName: string;
  id?: string;
  classes: string[];
  attributes: Record<string, string>;
}

// 从 outerHTML 的开标签抽取 tag/id/class/属性。扩展已提供结构化字段（selector、
// textSnapshots、computedStyles），此处仅补 tagName/id/class/attributes，故不需要
// 完整 HTML parser：正则匹配开标签 + 逐个解析属性即可，零依赖。
const OPEN_TAG_RE = /^\s*<([a-zA-Z][\w-]*)((?:\s+[^<>]*?)?)\/?>/u;
const ATTR_RE = /([^\s=/]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gu;

export function parseOpenTag(html: string): { element: ParsedTag | null; warnings: string[] } {
  const warnings: string[] = [];
  const match = OPEN_TAG_RE.exec(html);
  if (!match) {
    warnings.push('No element found in HTML');
    return { element: null, warnings };
  }

  const tagName = match[1].toUpperCase();
  const attrs: Record<string, string> = {};
  let attrMatch: RegExpExecArray | null;
  ATTR_RE.lastIndex = 0;
  // eslint-disable-next-line no-cond-assign
  while ((attrMatch = ATTR_RE.exec(match[2])) !== null) {
    const name = attrMatch[1];
    const value = attrMatch[3] ?? attrMatch[4] ?? attrMatch[5] ?? '';
    attrs[name] = value;
  }

  const classAttr = attrs.class ?? '';
  const classes = classAttr.split(/\s+/u).filter(Boolean);

  return {
    element: {
      tagName,
      id: attrs.id || undefined,
      classes,
      attributes: attrs,
    },
    warnings,
  };
}

export function generateSelector(element: ParsedTag): string {
  let selector = element.tagName.toLowerCase();
  if (element.id) selector += `#${element.id}`;
  if (element.classes.length > 0) selector += `.${element.classes.join('.')}`;
  return selector;
}
