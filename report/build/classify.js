// 공고 분류 규칙 (2026-11-09 사용자 기준). 대시보드에 인라인되고 Node에서도 테스트 가능.
function startingSalaryRange(info) {
  // 신입 기본급(계약 연봉, 성과급 별도) 범위 [하한, 상한] (만원)
  var ms = info && info.masterSalary;
  if (ms && Array.isArray(ms.baseRangeManwon) && ms.baseRangeManwon.length === 2) {
    var lo = Number(ms.baseRangeManwon[0]), hi = Number(ms.baseRangeManwon[1]);
    if (Number.isFinite(lo) && Number.isFinite(hi)) return [lo, hi];
  }
  if (info && Array.isArray(info.estimatedStartingSalaryRange) && info.estimatedStartingSalaryRange.length === 2) {
    var rlo = Number(info.estimatedStartingSalaryRange[0]), rhi = Number(info.estimatedStartingSalaryRange[1]);
    if (Number.isFinite(rlo) && Number.isFinite(rhi)) return [rlo, rhi];
  }
  return null;
}
function startingSalaryAmount(info) {
  // 4,000만원 기준 판정에는 신입 기본급(성과급 별도) 범위의 중앙값을 사용
  var range = startingSalaryRange(info);
  if (range) return Math.round((range[0] + range[1]) / 2);
  if (info && Number.isFinite(info.estimatedStartingSalary)) return info.estimatedStartingSalary;
  const salary = String(info && info.startingSalary || "").split(/[（(]/)[0];
  if (/미확인|확인\s*(불가|안)|정보\s*없/.test(salary)) return null;
  const match = salary.match(/([\d,]{4,6})\s*만/);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}
function classifyPosting(p, info) {
  var title = p.title || "", jf = p.jobFunction || "", et = p.employmentType || "";
  var req = (p.requiredQualifications || ""), desc = p.jobDescription || "";
  var noteTxt = p.addedBy === "claude" ? "" : (p.note || "");
  var job = title + " " + jf;
  var reasons = [];

  var CORE = /배양|정제|\bDS\b|\bDP\b|원액|완제|바이오의약품|생산|공정개발|공정연구|MSAT|기술이전|Tech\s*Transfer|\bQC\b|품질관리|분석|시험법|이화학|미생물|R&D|연구|단백질|항체|세포|발효|비임상|효력/i;
  var NONBIO_EXCL = /영업|마케팅|\bMR\b|MR\)|인허가|\bRA\b|Regulatory|약사|경영지원|총무|인사|구매|\bIR\b|상품기획|소비자상담|준법|정보보호/i;
  var isCore = CORE.test(job);
  var MIXED = /생산|품질|연구|개발|바이오|\bQC\b|\bQA\b/i;

  if (p.excluded && !["fixed-term", "low-salary"].includes(p.excluded)) {
    var map = { "non-science": "영업·마케팅·경영지원 등 제외 직무", "small-company": "중소기업", "low-salary": "기본급 4천만원 미만", "associate-only": "전문학사 이하 모집(학사 이상은 경력만)", "no-verified-fit": "세부 직무·지원 자격 미확인" };
    reasons.push(map[p.excluded] || "제외 표시");
  }
  if (NONBIO_EXCL.test(job) && !isCore && !MIXED.test(job)) reasons.push("영업·마케팅·RA·약사·경영지원 직무");

  if (/파트타임|파트타이머|아르바이트|단순생산|생산보조|보조직|포장지원|이물검사/.test(job + " " + et)) reasons.push("보조직·파트타임");
  var isMultiTrack = (/부문별|각\s*부문|통합공고|인턴\s*사원|인재\s*DB|인재\s*Pool|상시\s*인재/i.test(title) || /부문별\s*상이/.test(req)) && !/생산직|공무|기술지원부/.test(title);
  var FIELD_OP = /생산직|생산기능|생산지원|생산기술팀\(OP\)|생산기술\(.*포장|\(OP\)|설비관리\s*운전|설비운전|설비관리|설비지원|공무팀|공무기술|공무|TE팀|기술지원부|보관관리|입출고|포장작업|포장\s*Supporter|포장\s*지원|완제품\s*포장|포장\s*공정|포장\)|포장\s*\(신입|포장\s*\/\s*DP|생산\s*\(신입|기술사원|이천\s*창고|물류|생산·공정\(건강기능식품\s*OP\)|생산\(주사제|생산\(의약품\s*제조|생산\(일회용|연질생산|API\s*생산|API생산팀|완제공정|완제\s*생산/;
  if (!isMultiTrack && FIELD_OP.test(job + " " + title)) reasons.push("현장 생산·설비·공무·물류직");
  if (!isMultiTrack && /4조\s*3교대|3교대|2교대|교대근무|지게차/.test(req + " " + et + " " + desc)) reasons.push("교대·현장 오퍼레이터");
  var convertible = /전환|채용\s*연계/.test(et + " " + title + " " + desc + " " + noteTxt) && !/전환\s*(불가|없)/.test(et + " " + noteTxt);
  var isIntern = /인턴/.test(et + " " + title);
  var emp = "regular";
  if (isIntern) emp = convertible ? "conv_intern" : (/체험형/.test(et + " " + title) ? "experience_intern" : "intern_unknown");
  else if (/계약직|기간제/.test(et + " " + title) && !/정규직/.test(et)) emp = "fixed_term";
  if (/경력/.test(et) && !/신입|무관/.test(et)) reasons.push("경력직 전용");
  var eduTxt = String(p.requiredQualifications || "") + " " + title;
  var cleanEdu = eduTxt.replace(/대졸\s*\(2[,·~]3년제?\)/g, "전문학사").replace(/전문학사|초대졸|전문대졸?/g, "").replace(/학사\s*이상\s*(?:포함|지원\s*가능)/g, "");
  if (/전문학사|초대졸/.test(req) && /(?:^|[^전문])학사\s*(?:학위\s*)?이상\s*(?:소지자(?:는)?\s*)?지원\s*불가/.test(req) && !isMultiTrack) reasons.push("학사 이상 지원 불가");
  if (/전문학사|초대졸|고졸|고교\s*(?:이상|졸업)|고등학교\s*졸업|전문대|2~3년제|대졸\s*\(2[,·~]3년제?\)|학력\s*무관/.test(eduTxt) && !/4년제|학사|석사|박사|대학원/.test(cleanEdu) && !isMultiTrack && !/연구소/.test(title)) reasons.push("고졸·전문학사 이하 모집");

  if (/보훈대상|보훈\s*(?:대상자|특채)|장애인\s*(?:채용|전형)|취업보호대상자?\s*(?:한정|전용)/.test(title)) reasons.push("보훈·장애인 대상 한정 모집");

  var pool = /상시|인재\s*풀|Talent\s*Pool/i.test(title + " " + jf + " " + et + " " + noteTxt);

  var salaryNum = Number.isFinite(p.annualSalaryManwon) ? p.annualSalaryManwon : startingSalaryAmount(info);
  if (salaryNum !== null && salaryNum < 4000) reasons.push("기본급 4천만원 미만(" + salaryNum + "만원 추정)");

  var track = "adjacent";
  var NONBIO_RND = /화장품|식품|합성|제제|제형|소재|화학/;
  var BIO_KEEP = /발효|바이오|배양|세포|단백|항체|원료\s*분석|정제/;
  if (/연구|R&D|개발/.test(job) && NONBIO_RND.test(job) && !BIO_KEEP.test(job)) track = "lowprio";
  else if (isCore) track = "core";

  var edu = req + " " + title + " " + jf + " " + desc + " " + noteTxt;
  var master = "표기 없음";
  if (/석사\s*(이상|↑|필수)|학력\s*석사/.test(edu) && !/학사\s*이상|대졸\s*이상|학력\s*대졸/.test(edu)) master = "석사 필수";
  else if (/석사.{0,8}우대|우대.{0,25}석사|박사.{0,8}우대/.test(edu)) master = "석사 우대";
  else if (/석사\s*(이상|↑|필수)/.test(edu)) master = "석사 이상 포함(학사 가능 직무 혼재)";

  var newgrad = /신입/.test(et + " " + title) ? "가능" : (/무관/.test(et) ? "가능(경력무관)" : "확인 필요");

  var section = reasons.length ? "excluded" : (track === "lowprio" ? "low" : (pool ? "pool" : "main"));
  var companySize = String(info && info.companySize || "");
  var isLargeCompany = /대기업/.test(companySize);
  var isResearchRole = /연구|R&D|research/i.test(job);
  var salaryVerified = salaryNum !== null && salaryNum >= 4000;
  // 중견은 연구직 또는 확인된 연봉 4천만원 이상만 추천. 미확인 QC/생산은 추천하지 않는다.
  var companyFit = isLargeCompany || isResearchRole || salaryVerified;
  var recommend = (section === "main" || section === "pool") && track === "core" && companyFit;
  var salaryStatus = info && info.masterSalary ? info.masterSalary.status : null;
  return { recommend: recommend, section: section, reasons: reasons, track: track, emp: emp, pool: pool, master: master, newgrad: newgrad, salaryNum: salaryNum, salaryRange: startingSalaryRange(info), salaryStatus: salaryStatus };
}
if (typeof module !== "undefined") module.exports = { classifyPosting, startingSalaryAmount, startingSalaryRange };
