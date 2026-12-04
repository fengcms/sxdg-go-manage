import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { adminPath, useDetail } from "../api/admin";
import { ResourceList } from "../components/data/ResourceList";
import { ActionDialog, type ActionSpec } from "../components/feedback/ActionDialog";
import { Details } from "../components/feedback/Details";
import { State } from "../components/feedback/State";
import { Button, Card } from "../components/ui";
import { dateText } from "../lib/utils";
import { useAuth } from "../store/auth";
import { ReconciliationAlternative } from "./ReconciliationAlternative";
import {
  type CorrectionPaymentSummary,
  ReconciliationFundingActions,
  type ReconciliationFundSummary,
} from "./ReconciliationFunding";
import {
  ReconciliationCalendar,
  ReconciliationHandlingActions,
  ReconciliationMaterialList,
  reconciliationActionLabels,
} from "./ReconciliationHandling";
import { ReconciliationRecovery } from "./ReconciliationRecovery";

export interface ReconciliationCase {
  id: number;
  orderId: number;
  orderItemId?: number;
  beneficiaryRole: string;
  sourceKind: string;
  sourceId: number;
  originalSnapshot: Record<string, unknown>;
  reason: string;
  status: string;
  version: number;
  createdAt: string;
  respondedAt?: string;
  materialsCompletedAt?: string;
  materialVersion?: number;
  completedMaterialVersion?: number;
  materialsReady?: boolean;
  responseOverdue?: boolean;
  responseWasLate?: boolean;
  resolutionOverdue?: boolean;
  responsibility?: string;
  responsibilityFinding?: string;
  responsibilityValid?: boolean;
  fundId?: number;
  calendarPending: boolean;
  responseDueAt?: string;
  resolutionDueAt?: string;
}
const statuses: Record<string, string> = {
  open: "已登记待核对",
  verifying: "财务核对中",
  pending_review: "等待独立复核",
  ready: "待执行",
  manual: "人工处理中",
  resolved: "已完成",
  rejected: "已驳回",
};
const sources: Record<string, string> = {
  refund: "原退款",
  wallet: "钱包流水",
  settlement: "历史整单结算",
};

export function reconciliationIntakeAction(): ActionSpec {
  const requestKey = crypto.randomUUID();
  return {
    title: "登记独立纠错案",
    path: adminPath("reconciliation-cases"),
    method: "POST",
    description: "登记已出款订单的资金差错，关联原资金记录。建案后由财务核对差额。",
    fields: [
      { key: "orderId", label: "原订单内部编号", required: true },
      {
        key: "sourceKind",
        label: "原资金记录类型",
        type: "select",
        default: "wallet",
        required: true,
        options: Object.entries(sources).map(([value, label]) => ({ value, label })),
      },
      { key: "sourceId", label: "原资金记录内部编号", required: true },
      {
        key: "beneficiaryRole",
        label: "需要核对差额的参与方",
        type: "select",
        default: "provider",
        required: true,
        options: [
          { value: "provider", label: "服务者" },
          { value: "employer", label: "雇主" },
        ],
      },
      { key: "reason", label: "问题说明（可向当事人展示）", type: "textarea", required: true },
    ],
    validate: (values) =>
      Object.fromEntries(
        ["orderId", "sourceId"]
          .filter(
            (key) =>
              !/^\d+$/.test(values[key] || "") ||
              !Number.isSafeInteger(Number(values[key])) ||
              Number(values[key]) <= 0,
          )
          .map((key) => [key, "请输入有效的内部编号"]),
      ),
    build: (values) => ({
      requestKey,
      orderId: Number(values.orderId),
      sourceKind: values.sourceKind,
      sourceId: Number(values.sourceId),
      beneficiaryRole: values.beneficiaryRole,
      reason: values.reason,
    }),
    successMessage: "已登记待核对，尚未核准补差",
  };
}

export function ReconciliationReadout({ row }: { row: ReconciliationCase }) {
  return (
    <>
      <Details
        fields={[
          ["案件编号", `#${row.id}`],
          [
            "原订单",
            <Link key="order" to={`/orders/${row.orderId}`}>
              #{row.orderId}
            </Link>,
          ],
          ["状态", statuses[row.status] || "状态待核对"],
          ["问题说明", row.reason],
          ["参与方", row.beneficiaryRole === "employer" ? "雇主" : "服务者"],
          ["原资金记录", `${sources[row.sourceKind] || row.sourceKind} #${row.sourceId}`],
          ["原班次", row.orderItemId ? `#${row.orderItemId}` : "整单记录"],
          ["建案时间", dateText(row.createdAt)],
          [
            "响应承诺",
            row.responseDueAt
              ? dateText(row.responseDueAt)
              : "1个工作日内响应，具体时间待工作日历核验",
          ],
          [
            "核对承诺",
            row.resolutionDueAt ? dateText(row.resolutionDueAt) : "材料齐全后3个工作日给出核对结果",
          ],
        ]}
      />
      <Details
        fields={[
          [
            "首次响应",
            row.respondedAt
              ? dateText(row.respondedAt)
              : row.responseOverdue
                ? "待响应（已逾期）"
                : "待响应",
          ],
          [
            "响应是否逾期",
            row.respondedAt ? (row.responseWasLate ? "首次响应已逾期" : "未逾期") : "尚未响应",
          ],
          [
            "材料核验",
            row.materialsReady
              ? `当前材料已核验（版本 ${row.completedMaterialVersion}）`
              : `当前材料待核验（版本 ${row.materialVersion || 0}）`,
          ],
          [
            "首次材料齐全",
            row.materialsCompletedAt ? dateText(row.materialsCompletedAt) : "待确认",
          ],
          [
            "核对时限状态",
            row.resolutionDueAt
              ? row.resolutionOverdue
                ? "已超过当前核对承诺"
                : "按已确认时限办理"
              : "待材料齐全及日历核验",
          ],
        ]}
      />
      <h3>建案时原账快照</h3>
      <Details
        fields={Object.entries(row.originalSnapshot).map(([key, value]) => [
          snapshotLabels[key] || key,
          value == null ? "未记录" : String(value),
        ])}
      />
    </>
  );
}
const snapshotLabels: Record<string, string> = {
  id: "原记录编号",
  number: "原退款编号",
  slotId: "原记录班次",
  amount: "原记录金额（元）",
  fee: "原服务费（元）",
  status: "原记录状态码",
  channelStatus: "原渠道状态",
  completedAt: "原完成时间",
  applicantId: "原申请方",
  respondentId: "原响应方",
  userId: "原入账账号",
  type: "原流水类型",
  refType: "原引用类型",
  refId: "原引用编号",
  createdAt: "原流水时间",
  providerId: "原服务者",
  settledAt: "原结算时间",
};

export default function ReconciliationCases() {
  const { id } = useParams();
  const role = useAuth((state) => state.user?.adminRole);
  const [action, setAction] = useState<ActionSpec | null>(null);
  const detail = useDetail<{
    case: ReconciliationCase;
    fund?: ReconciliationFundSummary;
    payment?: CorrectionPaymentSummary;
    events: {
      id: number;
      action: string;
      note: string;
      created_at: string;
      details?: { previousResolutionDueAt?: string; resolutionDueAt?: string };
    }[];
    materials: { id: number; note: string; imageUrls: string[]; createdAt: string }[];
  }>(`reconciliation-cases/${id}`, !!id);
  if (id)
    return (
      <Card>
        <h1>独立纠错案 #{id}</h1>
        <Link to="/reconciliation-cases">返回案件列表</Link>
        <State loading={detail.isLoading} error={detail.error} retry={() => void detail.refetch()}>
          {detail.data && (
            <>
              <ReconciliationReadout row={detail.data.case} />
              <ReconciliationFundingActions
                row={detail.data.case}
                fund={detail.data.fund}
                payment={detail.data.payment}
                onAction={setAction}
              />
              {detail.data.payment && (
                <ReconciliationAlternative
                  row={detail.data.case}
                  payment={detail.data.payment}
                  onAction={setAction}
                />
              )}
              <ReconciliationHandlingActions
                row={detail.data.case}
                onAction={setAction}
                onRefresh={() => void detail.refetch()}
              />
              <ReconciliationMaterialList materials={detail.data.materials || []} />
              <ReconciliationRecovery
                row={detail.data.case}
                payment={detail.data.payment}
                onAction={setAction}
              />
              <h3>办理记录</h3>
              {detail.data.events.map((event) => (
                <p key={event.id}>
                  {dateText(event.created_at)} ·{" "}
                  {reconciliationActionLabels[event.action] || event.action} · {event.note}
                  {event.details?.previousResolutionDueAt && (
                    <>
                      {" "}
                      · 原截止 {dateText(event.details.previousResolutionDueAt)} → 新截止{" "}
                      {dateText(event.details.resolutionDueAt)}
                    </>
                  )}
                </p>
              ))}
            </>
          )}
        </State>
        {action && <ActionDialog spec={action} onClose={() => setAction(null)} />}
      </Card>
    );
  return (
    <>
      <ResourceList<ReconciliationCase>
        kind="reconciliation-cases"
        title="独立纠错案"
        description="已出款订单的资金差错核对"
        extra={<ReconciliationCalendar onAction={setAction} />}
        actions={
          (role === "customer_service" || role === "super_admin") && (
            <Button onClick={() => setAction(reconciliationIntakeAction())}>登记独立纠错案</Button>
          )
        }
        columns={[
          {
            key: "id",
            label: "案件",
            render: (row) => <Link to={`/reconciliation-cases/${row.id}`}>#{row.id}</Link>,
          },
          {
            key: "orderId",
            label: "原订单",
            render: (row) => <Link to={`/orders/${row.orderId}`}>#{row.orderId}</Link>,
          },
          { key: "reason", label: "问题说明", render: (row) => row.reason },
          { key: "status", label: "状态", render: (row) => statuses[row.status] || "状态待核对" },
          { key: "createdAt", label: "建案时间", render: (row) => dateText(row.createdAt) },
        ]}
      />
      {action && <ActionDialog spec={action} onClose={() => setAction(null)} />}
    </>
  );
}
