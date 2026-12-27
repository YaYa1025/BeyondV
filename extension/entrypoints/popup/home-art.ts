const drawings = {
  bird: `<path fill="#ffed27" d="M23 47Q8 46 11 36Q2 31 20 26Q25 15 40 14Q28 0 48 10Q59 -4 63 5Q66 10 56 16Q68 18 70 31Q81 14 84 25L83 32Q95 31 87 42Q81 51 69 49Q63 63 31 58L24 64L24 57Q10 57 23 47Z"/>
  <path d="M22 47Q30 47 33 41M48 59L47 64"/><g fill="#17110f" stroke="none"><ellipse cx="42" cy="31" rx="2.4" ry="4"/><ellipse cx="56" cy="29" rx="2.4" ry="4"/></g><path stroke-width="2.4" fill="#ffad34" d="M48 36Q59 33 54 39Q51 43 48 36Z"/><path stroke="#ffdc00" d="M80 12Q86 12 88 17M83 4Q95 5 97 14"/>`,
  incoming: `<path d="M55 72Q36 75 13 70Q16 55 33 50C-8 19 72 -4 66 36Q65 45 54 50L62 55"/><path stroke="#ffdc00" d="M17 17L7 9M13 28L3 26M27 10L23 2"/><path stroke-width="4" d="M38 31v2M51 31v2M40 39q5 6 10 0"/><path fill="#ffed27" d="M65 48Q74 46 74 53V59H81Q90 59 87 70H74V77Q74 84 61 81V70H52Q45 69 48 59H61V53Q61 48 65 48Z"/>`,
  outgoing: `<path d="M54 72Q34 75 9 70Q12 56 29 50C-14 20 63 -4 62 33Q62 44 51 50"/><path stroke-width="4" d="M29 30v2M41 30v2"/><ellipse cx="35" cy="41" rx="3" ry="4" stroke-width="3"/><path d="M65 8C73 -5 91 12 76 18L73 21M70 29h.2"/><path fill="#ffed27" d="M55 44L36 61L56 76V67Q79 66 64 80Q97 78 85 57Q80 49 58 54Z"/>`,
  rank: `<path d="M24 18H8Q7 42 28 43M64 18H79Q81 41 60 43M44 53V69"/><path fill="#ffed27" d="M22 11Q43 8 66 10Q69 55 44 55Q20 55 22 11ZM25 76Q25 66 44 66Q63 66 63 76Z"/><path fill="currentColor" stroke-width="3" d="M44 21L48 29L57 30L50 36L52 44L44 40L36 44L38 36L31 30L40 29Z"/><path stroke="#ffdc00" d="M74 8L78 3M85 13L89 11"/>`,
  analysis: `<path d="M8 42Q47 31 73 9M59 8L74 7L77 20"/><path fill="#ffed27" d="M11 54H26V75H11ZM36 42H51V75H36ZM61 30H76V75H61Z"/><path stroke="#ffdc00" d="M19 23L12 17M29 16L26 7"/>`,
  compare: `<circle cx="32" cy="46" r="27" fill="#ffed27"/><circle cx="60" cy="46" r="27"/><path stroke-width="3" d="M37 40L48 29M35 52L55 32M39 60L58 41M45 67L57 55"/><path stroke="#ffdc00" d="M60 8L62 2M72 13L80 6M83 20L89 18"/>`,
  check: `<path fill="#ffed27" d="M15 12Q40 8 70 12V68Q42 72 15 68Z"/><path d="M28 27L39 38L58 18M28 47L39 58L58 38"/><path stroke="#ffdc00" d="M79 13L88 6M84 24L92 22M73 7L75 2"/>`,
};
export function drawing(key:keyof typeof drawings){
  return `<svg class="bv-art" aria-hidden="true" viewBox="${key==='bird'?'0 -3 101 71':'-2 -3 96 90'}" fill="none" stroke="currentColor" stroke-width="${key==='bird'?4:6}" stroke-linejoin="round" stroke-linecap="round">${drawings[key]}</svg>`;
}
