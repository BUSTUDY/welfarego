/**
 * 상업적 이용 100% 자유 자체 제작 SVG 벡터 스티커 라이브러리
 * (사진 편집 및 영상 편집 공용)
 */

export const STICKER_CATEGORIES = [
  { id: "face", label: "얼굴 가리기" },
  { id: "badge", label: "안내·배지" },
  { id: "deco", label: "꾸미기·행사" },
  { id: "callout", label: "말풍선·화살표" },
];

const RAW_STICKERS = [
  // === 얼굴 가리기 ===
  {
    id: "smile",
    category: "face",
    name: "활짝 스마일",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="54" fill="#FFD43B" stroke="#E89E0C" stroke-width="4"/><circle cx="41" cy="48" r="6.5" fill="#2B2118"/><circle cx="79" cy="48" r="6.5" fill="#2B2118"/><ellipse cx="29" cy="64" rx="9" ry="5.5" fill="#FF8787" opacity="0.65"/><ellipse cx="91" cy="64" rx="9" ry="5.5" fill="#FF8787" opacity="0.65"/><path d="M36 69c5 16 43 16 48 0" fill="none" stroke="#2B2118" stroke-width="6" stroke-linecap="round"/></svg>`,
  },
  {
    id: "sunglasses",
    category: "face",
    name: "선글라스",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="54" fill="#FFD43B" stroke="#E89E0C" stroke-width="4"/><rect x="17" y="40" width="38" height="24" rx="8" fill="#1E293B"/><rect x="65" y="40" width="38" height="24" rx="8" fill="#1E293B"/><path d="M55 49h10M11 47h7M102 47h7" stroke="#1E293B" stroke-width="5" stroke-linecap="round"/><path d="M24 46l10 12M72 46l10 12" stroke="#64748B" stroke-width="3" stroke-linecap="round"/><path d="M40 79c8 9 32 9 40 0" fill="none" stroke="#2B2118" stroke-width="5.5" stroke-linecap="round"/></svg>`,
  },
  {
    id: "heart-eyes",
    category: "face",
    name: "하트눈",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="54" fill="#FFD43B" stroke="#E89E0C" stroke-width="4"/><path d="M39 58s-14-9-14-18a8 8 0 0 1 14-5 8 8 0 0 1 14 5c0 9-14 18-14 18Z" fill="#EF4444"/><path d="M81 58s-14-9-14-18a8 8 0 0 1 14-5 8 8 0 0 1 14 5c0 9-14 18-14 18Z" fill="#EF4444"/><path d="M37 72c6 15 40 15 46 0Z" fill="#991B1B"/><path d="M46 80c7 5 21 5 28 0" fill="#FB7185"/></svg>`,
  },
  {
    id: "wink",
    category: "face",
    name: "윙크",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="54" fill="#FFE066" stroke="#E89E0C" stroke-width="4"/><circle cx="42" cy="49" r="6.5" fill="#2B2118"/><path d="M69 50c4-7 14-7 18 0" fill="none" stroke="#2B2118" stroke-width="5.5" stroke-linecap="round"/><ellipse cx="30" cy="65" rx="8.5" ry="5" fill="#FF8787" opacity="0.65"/><ellipse cx="90" cy="65" rx="8.5" ry="5" fill="#FF8787" opacity="0.65"/><path d="M38 71c7 14 37 14 44 0" fill="none" stroke="#2B2118" stroke-width="5.5" stroke-linecap="round"/></svg>`,
  },
  {
    id: "bear",
    category: "face",
    name: "귀여운 곰",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="26" cy="30" r="18" fill="#A16236"/><circle cx="26" cy="30" r="9" fill="#D9A173"/><circle cx="94" cy="30" r="18" fill="#A16236"/><circle cx="94" cy="30" r="9" fill="#D9A173"/><circle cx="60" cy="64" r="46" fill="#B87344" stroke="#854D27" stroke-width="3"/><ellipse cx="60" cy="76" rx="22" ry="17" fill="#F3D5B5"/><circle cx="43" cy="54" r="5.5" fill="#2B1B12"/><circle cx="77" cy="54" r="5.5" fill="#2B1B12"/><ellipse cx="60" cy="69" rx="7" ry="5" fill="#3B2314"/><path d="M51 79c4 5 14 5 18 0" fill="none" stroke="#3B2314" stroke-width="3.5" stroke-linecap="round"/></svg>`,
  },
  {
    id: "cat",
    category: "face",
    name: "고양이",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M20 56 26 16l26 20Z" fill="#FB923C" stroke="#C2410C" stroke-width="3" stroke-linejoin="round"/><path d="M100 56 94 16 68 36Z" fill="#FB923C" stroke="#C2410C" stroke-width="3" stroke-linejoin="round"/><ellipse cx="60" cy="68" rx="45" ry="40" fill="#FDBA74" stroke="#C2410C" stroke-width="3"/><circle cx="43" cy="60" r="5.5" fill="#1F2937"/><circle cx="77" cy="60" r="5.5" fill="#1F2937"/><polygon points="60,72 54,66 66,66" fill="#F43F5E"/><path d="M50 77c4 4 8 3 10-2 2 5 6 6 10 2" fill="none" stroke="#1F2937" stroke-width="3.2" stroke-linecap="round"/><path d="M18 67h17M16 76h19M85 67h17M85 76h19" stroke="#9A3412" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  },
  {
    id: "rabbit",
    category: "face",
    name: "토끼",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><ellipse cx="42" cy="30" rx="11" ry="26" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="3"/><ellipse cx="42" cy="31" rx="5.5" ry="18" fill="#FDA4AF"/><ellipse cx="78" cy="30" rx="11" ry="26" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="3"/><ellipse cx="78" cy="31" rx="5.5" ry="18" fill="#FDA4AF"/><circle cx="60" cy="74" r="39" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="3"/><circle cx="45" cy="69" r="5" fill="#1E293B"/><circle cx="75" cy="69" r="5" fill="#1E293B"/><ellipse cx="33" cy="79" rx="7" ry="4.5" fill="#FDA4AF" opacity="0.7"/><ellipse cx="87" cy="79" rx="7" ry="4.5" fill="#FDA4AF" opacity="0.7"/><ellipse cx="60" cy="78" rx="5" ry="3.5" fill="#FB7185"/><path d="M52 86c3 4 7 3 8-2 1 5 5 6 8 2" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"/></svg>`,
  },
  {
    id: "puppy",
    category: "face",
    name: "강아지",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><ellipse cx="22" cy="60" rx="14" ry="27" transform="rotate(14 22 60)" fill="#92400E"/><ellipse cx="98" cy="60" rx="14" ry="27" transform="rotate(-14 98 60)" fill="#92400E"/><circle cx="60" cy="64" r="42" fill="#FDE68A" stroke="#B45309" stroke-width="3"/><ellipse cx="43" cy="56" rx="11" ry="13" fill="#B45309" opacity="0.25"/><circle cx="43" cy="56" r="5.5" fill="#1E293B"/><circle cx="77" cy="56" r="5.5" fill="#1E293B"/><ellipse cx="60" cy="70" rx="8" ry="6" fill="#1E293B"/><path d="M50 81c4 5 8 4 10-3 2 7 6 8 10 3" fill="none" stroke="#1E293B" stroke-width="3.5" stroke-linecap="round"/><ellipse cx="60" cy="87" rx="5.5" ry="6.5" fill="#FB7185"/></svg>`,
  },
  {
    id: "sunflower",
    category: "face",
    name: "해바라기",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><g fill="#FACC15" stroke="#CA8A04" stroke-width="2"><ellipse cx="60" cy="18" rx="10" ry="18"/><ellipse cx="60" cy="102" rx="10" ry="18"/><ellipse cx="18" cy="60" rx="18" ry="10"/><ellipse cx="102" cy="60" rx="18" ry="10"/><ellipse cx="30" cy="30" rx="10" ry="18" transform="rotate(-45 30 30)"/><ellipse cx="90" cy="90" rx="10" ry="18" transform="rotate(-45 90 90)"/><ellipse cx="90" cy="30" rx="10" ry="18" transform="rotate(45 90 30)"/><ellipse cx="30" cy="90" rx="10" ry="18" transform="rotate(45 30 90)"/></g><circle cx="60" cy="60" r="30" fill="#78350F"/><circle cx="50" cy="55" r="4" fill="#FEF08A"/><circle cx="70" cy="55" r="4" fill="#FEF08A"/><path d="M48 67c5 8 19 8 24 0" fill="none" stroke="#FEF08A" stroke-width="3.8" stroke-linecap="round"/></svg>`,
  },
  {
    id: "blossom",
    category: "face",
    name: "벚꽃",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><g fill="#FBCFE8" stroke="#EC4899" stroke-width="2.5"><path d="M60 58C46 34 48 12 60 12s14 22 0 46Z"/><path d="M60 58C46 34 48 12 60 12s14 22 0 46Z" transform="rotate(72 60 60)"/><path d="M60 58C46 34 48 12 60 12s14 22 0 46Z" transform="rotate(144 60 60)"/><path d="M60 58C46 34 48 12 60 12s14 22 0 46Z" transform="rotate(216 60 60)"/><path d="M60 58C46 34 48 12 60 12s14 22 0 46Z" transform="rotate(288 60 60)"/></g><circle cx="60" cy="60" r="14" fill="#F472B6"/><circle cx="60" cy="60" r="6" fill="#FEF08A"/></svg>`,
  },
  {
    id: "gold-star",
    category: "face",
    name: "황금 별",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><polygon points="60,8 75,41 112,45 84,70 92,107 60,88 28,107 36,70 8,45 45,41" fill="#FACC15" stroke="#CA8A04" stroke-width="4" stroke-linejoin="round"/><circle cx="49" cy="56" r="4.5" fill="#422006"/><circle cx="71" cy="56" r="4.5" fill="#422006"/><path d="M49 69c5 7 17 7 22 0" fill="none" stroke="#422006" stroke-width="4" stroke-linecap="round"/></svg>`,
  },
  {
    id: "heart-mask",
    category: "face",
    name: "하트 마스크",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M60 104S12 73 12 40a26 26 0 0 1 48-14 26 26 0 0 1 48 14c0 33-48 64-48 64Z" fill="#FB7185" stroke="#E11D48" stroke-width="4"/><circle cx="44" cy="48" r="5" fill="#FFFFFF"/><circle cx="76" cy="48" r="5" fill="#FFFFFF"/><path d="M45 64c6 9 24 9 30 0" fill="none" stroke="#FFFFFF" stroke-width="4.5" stroke-linecap="round"/></svg>`,
  },

  // === 안내·배지 ===
  {
    id: "badge-notice",
    category: "badge",
    name: "공지사항",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 72"><rect x="4" y="4" width="172" height="64" rx="16" fill="#1D4ED8" stroke="#FFFFFF" stroke-width="4"/><text x="90" y="47" text-anchor="middle" font-family="Malgun Gothic, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF">공지사항</text></svg>`,
  },
  {
    id: "badge-free",
    category: "badge",
    name: "무료",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 72"><rect x="4" y="4" width="132" height="64" rx="32" fill="#059669" stroke="#FFFFFF" stroke-width="4"/><text x="70" y="47" text-anchor="middle" font-family="Malgun Gothic, sans-serif" font-size="32" font-weight="800" fill="#FFFFFF">무 료</text></svg>`,
  },
  {
    id: "badge-new",
    category: "badge",
    name: "NEW",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 72"><rect x="4" y="4" width="132" height="64" rx="16" fill="#DC2626" stroke="#FEF08A" stroke-width="4"/><text x="70" y="48" text-anchor="middle" font-family="system-ui, sans-serif" font-size="34" font-weight="900" fill="#FFFFFF">NEW</text></svg>`,
  },
  {
    id: "badge-recruit",
    category: "badge",
    name: "모집중",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 72"><rect x="4" y="4" width="152" height="64" rx="18" fill="#EA580C" stroke="#FFFFFF" stroke-width="4"/><text x="80" y="47" text-anchor="middle" font-family="Malgun Gothic, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF">모집중</text></svg>`,
  },
  {
    id: "badge-event",
    category: "badge",
    name: "행사안내",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 72"><rect x="4" y="4" width="172" height="64" rx="16" fill="#0284C7" stroke="#FFFFFF" stroke-width="4"/><text x="90" y="47" text-anchor="middle" font-family="Malgun Gothic, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF">행사안내</text></svg>`,
  },
  {
    id: "badge-best",
    category: "badge",
    name: "추천",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="#F59E0B" stroke="#FFFFFF" stroke-width="5"/><circle cx="60" cy="60" r="42" fill="none" stroke="#FEF3C7" stroke-width="2.5" stroke-dasharray="6 4"/><text x="60" y="72" text-anchor="middle" font-family="Malgun Gothic, sans-serif" font-size="34" font-weight="900" fill="#FFFFFF">추천</text></svg>`,
  },
  {
    id: "badge-check",
    category: "badge",
    name: "필수확인",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 72"><rect x="4" y="4" width="172" height="64" rx="16" fill="#B91C1C" stroke="#FFFFFF" stroke-width="4"/><text x="90" y="47" text-anchor="middle" font-family="Malgun Gothic, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF">필수확인</text></svg>`,
  },
  {
    id: "badge-stamp",
    category: "badge",
    name: "완료 도장",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" fill="none" stroke="#DC2626" stroke-width="7"/><circle cx="60" cy="60" r="40" fill="none" stroke="#DC2626" stroke-width="2.5"/><text x="60" y="72" text-anchor="middle" font-family="Malgun Gothic, sans-serif" font-size="34" font-weight="900" fill="#DC2626" transform="rotate(-12 60 60)">완료</text></svg>`,
  },
  {
    id: "badge-thumb",
    category: "badge",
    name: "최고 엄지척",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="#2563EB"/><path d="M40 54h13l7-22c2-5 9-4 9 3v16h16c6 0 10 5 8 11l-5 21c-1 5-6 8-11 8H40V54Z" fill="#FFFFFF"/><rect x="26" y="54" width="12" height="37" rx="4" fill="#93C5FD"/></svg>`,
  },
  {
    id: "badge-ok",
    category: "badge",
    name: "체크마크",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="#10B981" stroke="#FFFFFF" stroke-width="5"/><path d="M35 61l17 17 34-36" fill="none" stroke="#FFFFFF" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },

  // === 꾸미기·행사 ===
  {
    id: "heart-red",
    category: "deco",
    name: "하트",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M60 104S12 72 12 40a25 25 0 0 1 48-12 25 25 0 0 1 48 12c0 32-48 64-48 64Z" fill="#EF4444"/><path d="M34 31c-6 4-10 11-9 18" fill="none" stroke="#FECACA" stroke-width="5" stroke-linecap="round"/></svg>`,
  },
  {
    id: "sparkle",
    category: "deco",
    name: "반짝이",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M62 8 72 44 108 54 72 64 62 100 52 64 16 54 52 44Z" fill="#FACC15" stroke="#EAB308" stroke-width="3" stroke-linejoin="round"/><path d="M26 16 30 28 42 32 30 36 26 48 22 36 10 32 22 28Z" fill="#38BDF8"/><path d="M95 78 99 88 109 92 99 96 95 106 91 96 81 92 91 88Z" fill="#FB7185"/></svg>`,
  },
  {
    id: "crown",
    category: "deco",
    name: "황금 왕관",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 100"><path d="M16 78 10 28l34 24L70 16l26 36 34-24-6 50Z" fill="#FACC15" stroke="#B45309" stroke-width="4" stroke-linejoin="round"/><rect x="16" y="76" width="108" height="14" rx="6" fill="#F59E0B" stroke="#B45309" stroke-width="3"/><circle cx="70" cy="58" r="7" fill="#EF4444"/><circle cx="42" cy="63" r="5" fill="#2563EB"/><circle cx="98" cy="63" r="5" fill="#10B981"/></svg>`,
  },
  {
    id: "ribbon",
    category: "deco",
    name: "리본",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 100"><path d="M68 48C46 20 14 22 14 48s32 28 54 0Z" fill="#F43F5E" stroke="#BE123C" stroke-width="3"/><path d="M72 48c22-28 54-26 54 0s-32 28-54 0Z" fill="#F43F5E" stroke="#BE123C" stroke-width="3"/><path d="M62 56 42 94l16-8 10 10 6-36Z" fill="#FB7185"/><path d="M78 56l20 38-16-8-10 10-6-36Z" fill="#FB7185"/><circle cx="70" cy="48" r="13" fill="#E11D48" stroke="#FFFFFF" stroke-width="3"/></svg>`,
  },
  {
    id: "party",
    category: "deco",
    name: "축하 폭죽",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M20 100 44 40l36 36Z" fill="#F59E0B" stroke="#B45309" stroke-width="3" stroke-linejoin="round"/><path d="M32 70l18 18M41 50l28 28" stroke="#FEF08A" stroke-width="4"/><circle cx="62" cy="24" r="6" fill="#EF4444"/><circle cx="88" cy="30" r="6" fill="#2563EB"/><circle cx="98" cy="56" r="6" fill="#10B981"/><path d="M56 36c6-10 14-14 20-16M74 44c10-6 20-4 26 2M80 62c12 2 20 10 22 18" fill="none" stroke="#EC4899" stroke-width="4" stroke-linecap="round"/></svg>`,
  },
  {
    id: "cake",
    category: "deco",
    name: "생신 케이크",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect x="20" y="56" width="80" height="44" rx="10" fill="#FDE68A" stroke="#D97706" stroke-width="3"/><path d="M20 64c10 10 20 10 27 0 7 10 19 10 26 0 7 10 17 10 27 0v-8H20Z" fill="#F472B6"/><rect x="42" y="34" width="8" height="22" rx="3" fill="#38BDF8"/><rect x="56" y="30" width="8" height="26" rx="3" fill="#FB7185"/><rect x="70" y="34" width="8" height="22" rx="3" fill="#34D399"/><path d="M46 22c5 6 5 11 0 12-5-1-5-6 0-12Z" fill="#FACC15"/><path d="M60 18c5 6 5 11 0 12-5-1-5-6 0-12Z" fill="#FACC15"/><path d="M74 22c5 6 5 11 0 12-5-1-5-6 0-12Z" fill="#FACC15"/><rect x="12" y="98" width="96" height="8" rx="4" fill="#94A3B8"/></svg>`,
  },
  {
    id: "gift",
    category: "deco",
    name: "선물 상자",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect x="20" y="48" width="80" height="58" rx="8" fill="#3B82F6" stroke="#1D4ED8" stroke-width="3"/><rect x="14" y="34" width="92" height="20" rx="6" fill="#60A5FA" stroke="#1D4ED8" stroke-width="3"/><rect x="52" y="34" width="16" height="72" fill="#FACC15"/><path d="M60 34C42 12 24 22 36 34ZM60 34c18-22 36-12 24 0Z" fill="#FACC15" stroke="#CA8A04" stroke-width="3"/></svg>`,
  },
  {
    id: "bouquet",
    category: "deco",
    name: "꽃다발",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M36 56 60 108 84 56Z" fill="#FDE68A" stroke="#D97706" stroke-width="3" stroke-linejoin="round"/><circle cx="42" cy="44" r="15" fill="#FB7185"/><circle cx="78" cy="44" r="15" fill="#F472B6"/><circle cx="60" cy="34" r="16" fill="#EF4444"/><circle cx="60" cy="52" r="14" fill="#FACC15"/><circle cx="60" cy="34" r="5" fill="#FEF08A"/><circle cx="42" cy="44" r="4" fill="#FEF08A"/><circle cx="78" cy="44" r="4" fill="#FEF08A"/><path d="M46 78h28" stroke="#EC4899" stroke-width="7" stroke-linecap="round"/></svg>`,
  },
  {
    id: "music",
    category: "deco",
    name: "음표",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M46 86V28l48-12v58" fill="none" stroke="#0284C7" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="36" cy="88" rx="15" ry="11" transform="rotate(-18 36 88)" fill="#0284C7"/><ellipse cx="84" cy="76" rx="15" ry="11" transform="rotate(-18 84 76)" fill="#0284C7"/></svg>`,
  },
  {
    id: "rainbow",
    category: "deco",
    name: "무지개",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 90"><path d="M16 78a54 54 0 0 1 108 0" fill="none" stroke="#EF4444" stroke-width="9"/><path d="M25 78a45 45 0 0 1 90 0" fill="none" stroke="#F59E0B" stroke-width="9"/><path d="M34 78a36 36 0 0 1 72 0" fill="none" stroke="#10B981" stroke-width="9"/><path d="M43 78a27 27 0 0 1 54 0" fill="none" stroke="#3B82F6" stroke-width="9"/></svg>`,
  },

  // === 말풍선·화살표 ===
  {
    id: "bubble-round",
    category: "callout",
    name: "둥근 말풍선",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120"><path d="M24 16h132a16 16 0 0 1 16 16v46a16 16 0 0 1-16 16H64l-26 18 6-18H24A16 16 0 0 1 8 78V32a16 16 0 0 1 16-16Z" fill="#FFFFFF" stroke="#1E293B" stroke-width="5" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "bubble-yellow",
    category: "callout",
    name: "노란 말풍선",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120"><path d="M24 16h132a16 16 0 0 1 16 16v46a16 16 0 0 1-16 16h-22l8 18-28-18H24A16 16 0 0 1 8 78V32a16 16 0 0 1 16-16Z" fill="#FEF08A" stroke="#CA8A04" stroke-width="5" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "bubble-burst",
    category: "callout",
    name: "강조 폭발",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><polygon points="80,6 96,28 128,14 124,42 154,54 128,74 142,102 108,94 94,116 74,94 42,112 46,84 12,78 36,56 16,30 50,36 62,10" fill="#FACC15" stroke="#DC2626" stroke-width="4" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "arrow-right",
    category: "callout",
    name: "강조 화살표 →",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 80"><path d="M12 28h88V12l48 28-48 28V52H12Z" fill="#EF4444" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "arrow-down",
    category: "callout",
    name: "아래 화살표 ↓",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 140"><path d="M32 10h26v72h20L45 130 12 82h20Z" fill="#2563EB" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "arrow-curve",
    category: "callout",
    name: "곡선 화살표",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 120"><path d="M20 96C24 46 62 28 112 38" fill="none" stroke="#EA580C" stroke-width="11" stroke-linecap="round"/><path d="M96 18 126 40 92 56" fill="none" stroke="#EA580C" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "ring-highlight",
    category: "callout",
    name: "강조 빨간 원",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 140"><ellipse cx="70" cy="70" rx="58" ry="54" fill="none" stroke="#EF4444" stroke-width="10" stroke-linecap="round"/></svg>`,
  },
  {
    id: "banner-ribbon",
    category: "callout",
    name: "제목 배너",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 74"><path d="M10 16h200l-14 21 14 21H10l14-21Z" fill="#1D4ED8" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round"/></svg>`,
  },
];

export const STICKERS = RAW_STICKERS.map((item) => ({
  ...item,
  dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(item.svg)}`,
}));

const imageCache = new Map();

export function loadStickerImage(stickerOrUrl) {
  const url = typeof stickerOrUrl === "string" ? stickerOrUrl : stickerOrUrl.dataUrl;
  if (imageCache.has(url)) return imageCache.get(url);
  const promise = new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
  imageCache.set(url, promise);
  return promise;
}
