export function bindCollapse(panel, toggle) {
  toggle.addEventListener("click", () => {
    const collapsed = panel.classList.toggle("collapsed");
    toggle.textContent = collapsed ? "+" : "–";
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.title = collapsed ? "Expand" : "Collapse";
  });
}

export function showPanelTab(panel, tab) {
  panel.querySelectorAll(".tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  panel.querySelectorAll(".tab-pane").forEach((pane) => {
    pane.hidden = pane.id !== `tab-${tab}`;
  });
}

export function bindTabs(panel) {
  panel.querySelectorAll(".tabs [data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => showPanelTab(panel, btn.dataset.tab));
  });
}
