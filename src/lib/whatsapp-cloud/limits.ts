import type { OutboundMessage } from "@/lib/whatsapp-cloud/client";
import { truncateTitle } from "@/lib/whatsapp-cloud/nav-ids";

/** Official WhatsApp Cloud API interactive limits used by this bot. */
export const WA_LIMITS = {
  maxListRows: 10,
  maxListSections: 10,
  maxButtonCount: 3,
  buttonTitle: 20,
  listButton: 20,
  rowTitle: 24,
  rowDescription: 72,
  rowId: 200,
  sectionTitle: 24,
  headerText: 60,
  bodyText: 1024,
  footerText: 60,
  textBody: 4096,
} as const;

export interface ListNavPlan {
  hasPrev: boolean;
  hasNext: boolean;
  includeBack: boolean;
  includeMenu: boolean;
}

export function countReservedNavRows(plan: ListNavPlan): number {
  let count = 0;
  if (plan.hasPrev) count += 1;
  if (plan.hasNext) count += 1;
  if (plan.includeBack) count += 1;
  if (plan.includeMenu) count += 1;
  return count;
}

/** Content rows that still fit after reserved navigation rows. */
export function contentRowBudget(plan: ListNavPlan): number {
  return Math.max(0, WA_LIMITS.maxListRows - countReservedNavRows(plan));
}

export type OutboundValidationIssue = {
  path: string;
  message: string;
};

export function validateOutboundMessage(message: OutboundMessage): OutboundValidationIssue[] {
  const issues: OutboundValidationIssue[] = [];

  if (message.type === "text") {
    if (!message.text.trim()) issues.push({ path: "text", message: "empty body" });
    if (message.text.length > WA_LIMITS.textBody) {
      issues.push({ path: "text", message: `body exceeds ${WA_LIMITS.textBody}` });
    }
    return issues;
  }

  if (message.type === "interactive_buttons") {
    if (!message.body.trim()) issues.push({ path: "body", message: "empty body" });
    if (message.body.length > WA_LIMITS.bodyText) {
      issues.push({ path: "body", message: `body exceeds ${WA_LIMITS.bodyText}` });
    }
    if (message.buttons.length < 1 || message.buttons.length > WA_LIMITS.maxButtonCount) {
      issues.push({ path: "buttons", message: "button count must be 1..3" });
    }
    for (const [index, button] of message.buttons.entries()) {
      if (!button.id || button.id.length > WA_LIMITS.rowId) {
        issues.push({ path: `buttons[${index}].id`, message: "invalid id length" });
      }
      if (!button.title.trim() || button.title.length > WA_LIMITS.buttonTitle) {
        issues.push({
          path: `buttons[${index}].title`,
          message: `title must be 1..${WA_LIMITS.buttonTitle}`,
        });
      }
    }
    return issues;
  }

  if (!message.body.trim()) issues.push({ path: "body", message: "empty body" });
  if (message.body.length > WA_LIMITS.bodyText) {
    issues.push({ path: "body", message: `body exceeds ${WA_LIMITS.bodyText}` });
  }
  if (message.header && message.header.length > WA_LIMITS.headerText) {
    issues.push({ path: "header", message: `header exceeds ${WA_LIMITS.headerText}` });
  }
  if (message.footer && message.footer.length > WA_LIMITS.footerText) {
    issues.push({ path: "footer", message: `footer exceeds ${WA_LIMITS.footerText}` });
  }
  if (!message.button.trim() || message.button.length > WA_LIMITS.listButton) {
    issues.push({ path: "button", message: `list button must be 1..${WA_LIMITS.listButton}` });
  }
  if (message.sections.length < 1 || message.sections.length > WA_LIMITS.maxListSections) {
    issues.push({ path: "sections", message: "section count must be 1..10" });
  }
  let totalRows = 0;
  for (const [sIndex, section] of message.sections.entries()) {
    if (section.title && section.title.length > WA_LIMITS.sectionTitle) {
      issues.push({
        path: `sections[${sIndex}].title`,
        message: `section title exceeds ${WA_LIMITS.sectionTitle}`,
      });
    }
    totalRows += section.rows.length;
    for (const [rIndex, row] of section.rows.entries()) {
      if (!row.id || row.id.length > WA_LIMITS.rowId) {
        issues.push({ path: `sections[${sIndex}].rows[${rIndex}].id`, message: "invalid id" });
      }
      if (!row.title.trim() || row.title.length > WA_LIMITS.rowTitle) {
        issues.push({
          path: `sections[${sIndex}].rows[${rIndex}].title`,
          message: `title must be 1..${WA_LIMITS.rowTitle}`,
        });
      }
      if (row.description && row.description.length > WA_LIMITS.rowDescription) {
        issues.push({
          path: `sections[${sIndex}].rows[${rIndex}].description`,
          message: `description exceeds ${WA_LIMITS.rowDescription}`,
        });
      }
    }
  }
  if (totalRows < 1 || totalRows > WA_LIMITS.maxListRows) {
    issues.push({
      path: "rows",
      message: `total rows must be 1..${WA_LIMITS.maxListRows}, got ${totalRows}`,
    });
  }
  return issues;
}

/** Truncate and re-validate so outbound Graph payloads never exceed Meta limits. */
export function normalizeOutboundMessage(message: OutboundMessage): OutboundMessage {
  if (message.type === "text") {
    return { type: "text", text: message.text.slice(0, WA_LIMITS.textBody) };
  }
  if (message.type === "interactive_buttons") {
    return {
      type: "interactive_buttons",
      body: message.body.slice(0, WA_LIMITS.bodyText),
      buttons: message.buttons.slice(0, WA_LIMITS.maxButtonCount).map((button) => ({
        id: button.id.slice(0, WA_LIMITS.rowId),
        title: truncateTitle(button.title, WA_LIMITS.buttonTitle),
      })),
    };
  }
  const sections = message.sections.slice(0, WA_LIMITS.maxListSections).map((section) => ({
    title: section.title ? truncateTitle(section.title, WA_LIMITS.sectionTitle) : undefined,
    rows: section.rows.map((row) => ({
      id: row.id.slice(0, WA_LIMITS.rowId),
      title: truncateTitle(row.title, WA_LIMITS.rowTitle),
      description: row.description
        ? truncateTitle(row.description, WA_LIMITS.rowDescription)
        : undefined,
    })),
  }));
  let remaining = WA_LIMITS.maxListRows;
  const capped = sections.map((section) => {
    const rows = section.rows.slice(0, remaining);
    remaining -= rows.length;
    return { ...section, rows };
  }).filter((section) => section.rows.length > 0);

  return {
    type: "interactive_list",
    header: message.header ? truncateTitle(message.header, WA_LIMITS.headerText) : undefined,
    body: message.body.slice(0, WA_LIMITS.bodyText),
    footer: message.footer ? truncateTitle(message.footer, WA_LIMITS.footerText) : undefined,
    button: truncateTitle(message.button, WA_LIMITS.listButton),
    sections: capped,
  };
}

export function assertValidOutbound(message: OutboundMessage): OutboundMessage {
  const normalized = normalizeOutboundMessage(message);
  const issues = validateOutboundMessage(normalized);
  if (issues.length > 0) {
    throw new Error(`invalid_whatsapp_payload:${issues[0]?.path}:${issues[0]?.message}`);
  }
  return normalized;
}
