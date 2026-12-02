// One public selection at a time can lead the shared page. Its marker lives
// on the section so it disappears automatically when that page unmounts.
export function clearPageChoice() {
  document.querySelector("[data-demo-chosen-detail]")?.removeAttribute("data-demo-chosen-detail");
}

export function showPageChoice(sectionId: string, detail: string, fromVisitor: boolean, edit?: "funding-draft") {
  const section = document.getElementById(sectionId);
  if (!section) return;
  clearPageChoice();
  section.dataset.demoChosenDetail = detail;
  if (fromVisitor) window.dispatchEvent(new CustomEvent("zl-demo-page-detail-edited", { detail: edit }));
  else if (section.getBoundingClientRect().bottom < 0 || section.getBoundingClientRect().top > window.innerHeight)
    section.scrollIntoView?.({ block: "center" });
}
