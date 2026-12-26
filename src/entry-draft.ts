import type { Entry } from './types.ts';
import { isHttpUrl } from './validation.ts';

export function suggestedName(entry: Entry) {
  if (entry.type === 'sim' && entry.issuer.trim()) {
    return [entry.issuer.trim(), entry.simType].filter(Boolean).join(' · ').slice(0, 300);
  }
  if (entry.type === 'address' && entry.line1.trim()) {
    return `${entry.city.trim() || entry.country.trim()}收件地址`.slice(0, 300);
  }
  return '';
}

export function prepareEntry(entry: Entry): Entry {
  return {
    ...entry,
    demo: false,
    name: entry.name.trim() || suggestedName(entry),
    country: entry.country.trim(),
    phone: entry.phone.trim(),
    number: entry.number.replace(/[\s-]/g, ''),
    mapUrl: entry.mapUrl.trim(),
    updatedAt: new Date().toISOString(),
  };
}

export type FieldError = { field: keyof Entry; message: string };

export function entryError(entry: Entry): FieldError | undefined {
  const payment = entry.type === 'bank' || entry.type === 'crypto';
  if (payment && !entry.name) return { field: 'name', message: '请输入卡片名称，或选择一张卡面。' };
  if (entry.type === 'sim' && !entry.issuer.trim()) return { field: 'issuer', message: '请填写运营商。' };
  if (entry.type === 'sim' && (!/^\+?[\d\s()-]{5,30}$/.test(entry.phone) || entry.phone.replace(/\D/g, '').length < 5)) {
    return { field: 'phone', message: '请填写有效的电话号码，包含国际区号。' };
  }
  if (!entry.country) return { field: 'country', message: '请选择或输入国家 / 地区。' };
  if (payment && entry.number && !/^(\d{4}|\d{12,19})$/.test(entry.number)) {
    return { field: 'number', message: '请填写末 4 位或 12–19 位数字。' };
  }
  if (entry.type === 'address' && !entry.line1.trim()) return { field: 'line1', message: '请填写街道地址。' };
  if (entry.type === 'address' && entry.mapUrl && !isHttpUrl(entry.mapUrl)) {
    return { field: 'mapUrl', message: '请输入 http:// 或 https:// 开头的地图链接。' };
  }
}
