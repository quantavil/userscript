import { icon } from "./dom";
import { openWithHandoff, takeHandoff } from "./handoff";

const deletePath = "/frmDeleteJobNo.aspx";
const prefix = "better-impexcube-delete:";
const jobPattern = /^[A-Za-z0-9/_-]{1,100}$/;

const openDelete = (job: string) =>
  openWithHandoff(deletePath, `${prefix}open:${job}`);

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function confirmDelete(
  job: string,
  input: HTMLInputElement,
  native: HTMLInputElement,
): void {
  const typed = element("input", "bic-delete-confirm-input");
  typed.type = "text";
  typed.autocomplete = "off";
  typed.spellcheck = false;
  const cancel = element("button", "bic-delete-cancel", "Cancel");
  const confirm = element("button", "bic-delete-confirm", "Delete job");
  cancel.type = confirm.type = "button";
  confirm.disabled = true;
  const dialog = element(
    "dialog",
    "bic-delete-dialog",
    element("h2", "", "Delete job?"),
    element(
      "p",
      "",
      "This will delete ",
      element("strong", "", job),
      ". Check the job details on this page before continuing.",
    ),
    element("label", "", "Type the job number to confirm", typed),
    element("div", "bic-delete-actions", cancel, confirm),
  );
  // Backdrop clicks and Escape close it; clicks on the dialog's padding do not.
  dialog.setAttribute("closedby", "any");
  const valid = () => typed.value.trim() === job && input.value.trim() === job;
  const update = () => {
    confirm.disabled = !valid();
  };
  typed.addEventListener("input", update);
  input.addEventListener("input", update);
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  confirm.addEventListener("click", () => {
    if (!valid()) return;
    confirm.disabled = true;
    native.click();
    update();
  });
  document.body.append(dialog);
  dialog.showModal();
  typed.focus();
}

export function installJobDelete(
  open: (job: string) => void = openDelete,
): void {
  if (location.pathname.toLowerCase() === deletePath.toLowerCase()) {
    const handoff = takeHandoff(prefix);
    if (handoff === null) return;
    const separator = handoff.indexOf(":");
    const phase = handoff.slice(0, separator);
    const job = handoff.slice(separator + 1);
    if (separator < 0 || !jobPattern.test(job)) return;
    const input = document.querySelector<HTMLInputElement>(
      "#ContentPlaceHolder1_txtJobno",
    );
    const go = document.querySelector<HTMLInputElement>(
      "#ContentPlaceHolder1_btngo",
    );
    const native = document.querySelector<HTMLInputElement>(
      "#ContentPlaceHolder1_btnChangeFyear",
    );
    if (phase === "open" && input && go && input.form) {
      input.value = job;
      window.name = `${prefix}loaded:${job}`;
      input.form.requestSubmit(go);
    } else if (phase === "loaded" && input?.value === job && native) {
      confirmDelete(job, input, native);
    }
    return;
  }
  if (location.pathname.toLowerCase() !== "/efrmjobdetails.aspx") return;
  const menu = document.querySelector("#myMenu");
  const grid = document.querySelector("#ContentPlaceHolder1_gvJobNo");
  if (!menu || !grid || menu.querySelector(".bic-delete-menu")) return;
  let job = "";
  const selectRow = (event: Event) => {
    const row = (event.target as Element).closest("tr");
    job = row?.querySelector(".jobnomenu")?.textContent?.trim() ?? "";
  };
  grid.addEventListener("mousedown", selectRow, true);
  grid.addEventListener("contextmenu", selectRow, true);
  const item = document.createElement("li");
  const link = element(
    "a",
    "",
    icon("M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 10v6M14 10v6"),
    "Delete job",
  );
  link.href = "#";
  item.append(link);
  item.className = "bic-delete-menu";
  item.addEventListener(
    "click",
    (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (job) open(job);
    },
    true,
  );
  menu.append(item);
}
