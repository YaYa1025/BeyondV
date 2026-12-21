import type { VerifiedType } from './metrics';

export function badge(author?: Element): VerifiedType {
  if (!author) return 'unknown';
  const icon = [...author.querySelectorAll('[data-testid="icon-verified"], [aria-label*="认证"], [aria-label*="verified" i], [data-verified-type], use[href*="#icon-verified-"]')]
    .find(el=>!el.closest('[data-testid="UserDescription"],[data-testid="tweetText"]'));
  if (!icon) return 'none';
  const label = [icon.getAttribute('aria-label'),icon.getAttribute('data-verified-type'),icon.getAttribute('href'),icon.querySelector('use')?.getAttribute('href'),icon.textContent].join(' ');
  if (/government|gray|grey|政府|灰色/i.test(label)) return 'government';
  if (/business|organization|gold|企业|组织|金色/i.test(label)) return 'business';
  if (/blue|premium|蓝色/i.test(label)) return 'blue';
  const svg=icon.closest('svg') ?? icon.querySelector('svg');
  if(svg){
    const style=getComputedStyle(svg);
    const fill=style.fill==='currentcolor'?style.color:style.fill;
    if(/^(rgb\(29, 155, 240\)|rgb\(29, 161, 242\))$/.test(fill)) return 'blue';
  }
  return 'unknown';
}

