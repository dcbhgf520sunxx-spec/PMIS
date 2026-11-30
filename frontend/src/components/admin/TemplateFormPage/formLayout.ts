import { Fragment, isValidElement } from 'react';
import type { ReactNode } from 'react';

export type TemplateFormLayout = {
  sections: Array<{ title: string; fields: string[] }>;
};

function hasContent(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(hasContent);
  if (isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment) {
    return hasContent(node.props.children);
  }
  return node !== null && node !== undefined && typeof node !== 'boolean' && node !== '';
}

export function resolveFormLayout(layout: TemplateFormLayout, fields: Record<string, ReactNode>) {
  const rendered = new Set<string>();
  const takeFields = (names: string[]) => names.flatMap((name) => {
    if (rendered.has(name) || !Object.hasOwn(fields, name) || !hasContent(fields[name])) return [];
    rendered.add(name);
    return [{ name, node: fields[name] }];
  });
  const sections = layout.sections.flatMap(({ title, fields: names }, index) => {
    const content = takeFields(names);
    return content.length ? [{ key: `section:${index}`, title, fields: content }] : [];
  });
  const remaining = takeFields(Object.keys(fields));
  if (remaining.length) sections.push({ key: 'remaining', title: '其他信息', fields: remaining });
  return sections;
}
