import type { ActionSpec } from "../components/feedback/ActionDialog";
import { useDetail } from "../api/admin";
import { adminPath } from "../api/admin";
import { Button, Card } from "../components/ui";
import { State } from "../components/feedback/State";
import { dateText } from "../lib/utils";
import { useAuth } from "../store/auth";
import type { ReconciliationCase } from "./ReconciliationCases";

export const reconciliationActionLabels: Record<string, string> = {
  created: "客服登记",
  alternative_handoff: "原路受限，财务承接",
  alternative_proposed: "财务核实替代收款渠道",
  alternative_authorized: "另一人独立授权替代渠道",
  alternative_rejected: "替代渠道退回，保留历史",
  alternative_receipt_submitted: "实际转账凭证待核验",
  alternative_receipt_rejected: "实际凭证退回，继续核查",

  assess_responsibility: "财务核定责任",
  propose_payment: "财务提出独立补差决定",
  payment_review_ready: "独立复核通过，等待实际执行",
  payment_succeeded: "独立补差实际入账",
  payment_channel_manual: "原路补差待财务核查，保留资金占用",
  payment_refund_receipt: "原路退款成功回执已核验",
  payment_failed: "补差实际执行未完成",
  payment_retry: "财务恢复原补差任务",
  payment_senior_review: "执行前新增累计风险，重新高级复核",
  payment_review_rejected: "补差决定已退回，原案继续核查",
  respond: "首次响应",
  add_material: "追加材料",
  complete_materials: "财务确认材料齐全",
  refresh_deadlines: "补齐承诺时间",
  extend_deadline: "核对时间延期",
};

export function reconciliationHandlingAction(
  row: ReconciliationCase,
  action: string,
  after: () => void,
): ActionSpec {
  return {
    title: reconciliationActionLabels[action],
    path: adminPath(`reconciliation-cases/${row.id}/actions`),
    method: "POST",
    description:
      action === "complete_materials"
        ? "确认当前全部材料，按首次材料齐全时间起算核对承诺。"
        : action === "extend_deadline"
          ? "登记延期原因、新截止时间，并通知本案当事人。"
          : "说明可向本案当事人展示。",
    fields: [
      {
        key: "note",
        label:
          action === "extend_deadline" ? "延期原因（对当事人可见）" : "办理说明（对当事人可见）",
        type: "textarea",
        required: true,
      },
      ...(action === "add_material"
        ? [
            {
              key: "imageUrl",
              label: "材料图片（可选）",
              type: "image" as const,
              uploadBiz: "checkin",
            },
          ]
        : []),
      ...(action === "extend_deadline"
        ? [
            {
              key: "dueAt",
              label: "新核对截止时间（北京时间）",
              type: "datetime-local" as const,
              required: true,
            },
          ]
        : []),
    ],
    validate: (values) => {
      const errors: Record<string, string> = {};
      if (!values.note?.trim() || Array.from(values.note.trim()).length > 255)
        errors.note = "请填写255字以内的说明";
      if (action === "extend_deadline") {
        const deadline = new Date(`${values.dueAt}+08:00`).getTime();
        if (
          !Number.isFinite(deadline) ||
          deadline <= Date.now() ||
          deadline <= new Date(row.resolutionDueAt || 0).getTime()
        )
          errors.dueAt = "请选择比原截止更晚的未来时间";
      }
      return errors;
    },
    build: (values) => ({
      version: row.version,
      action,
      note: values.note,
      ...(action === "add_material" ? { imageUrls: values.imageUrl ? [values.imageUrl] : [] } : {}),
      ...(action === "extend_deadline"
        ? { dueAt: new Date(`${values.dueAt}+08:00`).toISOString() }
        : {}),
    }),
    after,
  };
}

export function ReconciliationHandlingActions({
  row,
  onAction,
  onRefresh,
}: {
  row: ReconciliationCase;
  onAction: (spec: ActionSpec) => void;
  onRefresh: () => void;
}) {
  const role = useAuth((state) => state.user?.adminRole);
  const finance = role === "finance" || role === "super_admin";
  if (
    !["customer_service", "finance", "super_admin"].includes(role || "") ||
    !["open", "verifying"].includes(row.status)
  )
    return null;
  const actions = [
    ...(!row.respondedAt ? ["respond"] : []),
    "add_material",
    ...(finance &&
    row.respondedAt &&
    (row.materialVersion || 0) > (row.completedMaterialVersion || 0)
      ? ["complete_materials"]
      : []),
    ...(row.calendarPending ? ["refresh_deadlines"] : []),
    ...(finance && row.materialsReady && row.resolutionDueAt ? ["extend_deadline"] : []),
  ];
  return (
    <div className="actions">
      {actions.map((action) => (
        <Button
          key={action}
          variant="outline"
          onClick={() => onAction(reconciliationHandlingAction(row, action, onRefresh))}
        >
          {reconciliationActionLabels[action]}
        </Button>
      ))}
    </div>
  );
}

export function reconciliationCalendarAction(version: number, days: WorkDay[]): ActionSpec {
  return {
    title: "确认工作日历",
    path: adminPath("reconciliation-work-calendar"),
    method: "PUT",
    description: "逐日确认工作或休息。缺失日期保持未知；已有案件的承诺时间会保留。",
    fields: [
      {
        key: "days",
        label: "明确日期与工作安排（JSON数组）",
        type: "json",
        required: true,
        default: JSON.stringify(days, null, 2),
        description: "每项填写 date（YYYY-MM-DD）与 isWorkingDay（true 或 false）。",
      },
      { key: "reason", label: "日历核验依据或调整原因", type: "textarea", required: true },
    ],
    validate: (values): Record<string, string> => {
      try {
        const days: WorkDay[] = JSON.parse(values.days);
        const seen = new Set<string>();
        if (
          !Array.isArray(days) ||
          !days.length ||
          days.length > 366 ||
          days.some(
            (day) =>
              !day ||
              !/^\d{4}-\d{2}-\d{2}$/.test(day.date) ||
              !Number.isFinite(Date.parse(day.date)) ||
              new Date(day.date).toISOString().slice(0, 10) !== day.date ||
              typeof day.isWorkingDay !== "boolean" ||
              seen.has(day.date) ||
              !seen.add(day.date),
          )
        )
          return { days: "请逐日填写唯一日期和明确布尔值，最多366天" };
      } catch {
        return { days: "请填写有效JSON数组" };
      }
      return {};
    },
    build: (values) => ({ version, days: JSON.parse(values.days), reason: values.reason }),
  };
}
interface WorkDay {
  date: string;
  isWorkingDay: boolean;
}

export function ReconciliationCalendar({ onAction }: { onAction: (spec: ActionSpec) => void }) {
  const role = useAuth((state) => state.user?.adminRole);
  const shifted = Date.now() + 8 * 3600 * 1000;
  const from = new Date(shifted).toISOString().slice(0, 10),
    to = new Date(shifted + 14 * 86400 * 1000).toISOString().slice(0, 10);
  const result = useDetail<{ version: number; days: WorkDay[] }>(
    `reconciliation-work-calendar?from=${from}&to=${to}`,
  );
  return (
    <Card>
      <details>
        <summary>纠错工作日历</summary>
        <p>
          当前查看 {from} 至 {to}。每个日期都需明确确认，未填写日期为未知。
        </p>
        <State loading={result.isLoading} error={result.error} retry={() => void result.refetch()}>
          {result.data && (
            <>
              <p>
                日历版本 {result.data.version} · 已明确 {result.data.days.length} 天，未明确{" "}
                {15 - result.data.days.length} 天
              </p>
              {result.data.days.map((day) => (
                <p key={day.date}>
                  {day.date} · {day.isWorkingDay ? "工作" : "休息"}
                </p>
              ))}
              {role === "super_admin" && (
                <Button
                  variant="outline"
                  onClick={() =>
                    onAction(reconciliationCalendarAction(result.data.version, result.data.days))
                  }
                >
                  确认或调整工作日历
                </Button>
              )}
            </>
          )}
        </State>
      </details>
    </Card>
  );
}

export function ReconciliationMaterialList({
  materials,
}: {
  materials: { id: number; note: string; imageUrls: string[]; createdAt: string }[];
}) {
  return (
    <>
      <h3>追加材料</h3>
      {materials.length === 0 ? (
        <p>尚无追加材料</p>
      ) : (
        materials.map((material) => (
          <div key={material.id}>
            <p>
              #{material.id} · {dateText(material.createdAt)} · {material.note}
            </p>
            {material.imageUrls
              .filter(
                (url) =>
                  /^\/uploads\/checkin\/[\w./-]+$/.test(url) && !url.split("/").includes(".."),
              )
              .map((url, index) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">
                  材料图片 {index + 1}{" "}
                </a>
              ))}
          </div>
        ))
      )}
    </>
  );
}
