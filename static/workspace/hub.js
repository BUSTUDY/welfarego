const legacyDaycareFragments = [
  "#search", "#quickTitle", "#statusTitle", "#policyTitle", "#formTitle",
  "#agencyTitle", "#toolsHubTitle", "#homeChecklistBanner", "#homeDomainStrip"
];
if (legacyDaycareFragments.includes(window.location.hash)) {
  const daycarePath = document.currentScript.dataset.daycareUrl;
  window.location.replace(daycarePath + window.location.search + window.location.hash);
}

const form = document.querySelector("#service-search");
const queryInput = document.querySelector("#query");
const results = document.querySelector("#search-results");
const resultsTitle = document.querySelector("#results-title");
const searchStatus = document.querySelector("#search-status");
const resultList = document.querySelector("#result-list");
const menus = [...document.querySelectorAll('.masthead details[name="home-menu"]')];

const searchEntries = [...document.querySelectorAll("a[data-search-title]")].map((link) => ({
  title: link.dataset.searchTitle, href: link.href, keywords: link.dataset.keywords
}));
for (const card of document.querySelectorAll(".facility-card")) {
  const facility = card.querySelector("h3").textContent;
  const home = card.querySelector(".facility-main");
  searchEntries.push({ title: facility, href: home.href, keywords: "실무 안내 시설 자료" });
  for (const link of card.querySelectorAll(".facility-links a")) {
    const name = link.textContent;
    const keywords = {
      "평가매뉴얼": "평가 지표 자가진단 현장점검 평가 매뉴얼",
      "운영매뉴얼": "운영 안내 사업안내 인력배치 운영 매뉴얼",
      "표준서식": "서식자료 서식자료실 양식 문서 다운로드 표준 서식",
      "실무 도구": "실무 자동화 정산 계산기"
    };
    searchEntries.push({ title: facility + " " + name, href: link.href, keywords: keywords[name] });
  }
}
const normalize = (text) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const indexed = searchEntries.map((entry) => ({
  ...entry, index: normalize(entry.title + " " + entry.keywords)
}));

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const humanQuery = queryInput.value.trim();
  const terms = humanQuery.split(/\s+/u).map(normalize).filter(Boolean);
  const matches = terms.length ? indexed.filter((entry) => terms.every((term) => entry.index.includes(term))) : [];
  resultList.replaceChildren();
  for (const entry of matches) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = entry.href;
    link.textContent = entry.title;
    item.append(link);
    resultList.append(item);
  }
  results.hidden = false;
  searchStatus.textContent = matches.length
    ? `“${humanQuery}” 검색 결과 ${matches.length}개`
    : "일치하는 자료가 없습니다. 기관명이나 도구 이름으로 다시 검색해 보세요.";
  resultsTitle.focus({ preventScroll: true });
  results.scrollIntoView({ block: "nearest" });
});
for (const button of document.querySelectorAll("[data-query]")) {
  button.addEventListener("click", () => {
    queryInput.value = button.dataset.query;
    form.requestSubmit();
  });
}
document.querySelector("#close-results").addEventListener("click", () => {
  results.hidden = true;
  queryInput.focus();
});

document.addEventListener("click", (event) => {
  for (const menu of menus) {
    if (menu.open && (!menu.contains(event.target) || event.target.closest("a"))) menu.open = false;
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const menu = menus.find((menu) => menu.open);
  if (menu) {
    menu.open = false;
    if (menu.contains(event.target)) menu.querySelector("summary").focus();
  }
});
