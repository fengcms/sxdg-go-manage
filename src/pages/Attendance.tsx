import { useState } from "react";
import { Link } from "react-router-dom";
import { adminPath, useList } from "../api/admin";
import { Pagination } from "../components/data/DataTable";
import { ActionDialog, type ActionSpec } from "../components/feedback/ActionDialog";
import { Button, Card } from "../components/ui";
import { dateText, money } from "../lib/utils";
import { useAuth } from "../store/auth";

import { AppealPaymentActions, type AppealPaymentCase } from "./AppealPaymentActions";

interface Review extends AppealPaymentCase {
  id: number;
  orderId: number;
  orderSlotId: number;
  caseType: string;
  kind?: "SETTLEMENT" | "CANCEL_BENCH";
  version: number;
  reason: string;
  ownerId?: number;
  seniorReview: boolean;
  evidenceDeadline?: string;
  dataException?: boolean;
  evidenceCount?: number;
  canSupportWithoutCompensation?: boolean;
  claimCents?: number | null;
  slotEscrowCents?: number | null;
  orderEscrowCents?: number | null;
  compensationLimitCents?: number | null;
  settlementPreview?: {
    compensationCents: number;
    settlementGrossCents: number;
    feeCents: number;
    providerNetCents: number;
    unservedRefundCents: number;
  };
  evidenceClosed?: boolean;
  fundsNeedReview?: boolean;
  decision?: "support_without_compensation" | "support" | "reject";
  decidedAt?: string;
  finding?: string;
}
const appealDecisionLabels = {
  support_without_compensation: "支持申述 · 恢复原班次 · 无赔付",
  support: "支持申述",
  reject: "驳回申述",
};
interface Evidence {
  id: number;
  submittedBy: number;
  remark: string;
  imageUrls: string[];
  createdAt: string;
}

function evidenceWindowClosed(row: Review) {
  return (
    !row.dataException &&
    (row.evidenceClosed ??
      (!!row.evidenceDeadline && Date.now() >= Date.parse(row.evidenceDeadline)))
  );
}

function ReviewEvidence({ resource, caseId }: { resource: string; caseId: number }) {
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20 });
  const { page, pageSize } = pagination;
  const evidence = useList<Evidence>(`${resource}/${caseId}/evidence`, {
    page,
    page_size: pageSize,
  });
  return (
    <div>
      {evidence.isPending && <p>正在加载补证</p>}
      {evidence.isError && <p role="alert">补证加载失败</p>}
      {evidence.data?.total === 0 && <p>暂无补证</p>}
      {evidence.data?.items?.map((entry) => (
        <div key={entry.id}>
          <p>
            用户 #{entry.submittedBy} · {dateText(entry.createdAt)}
          </p>
          <p>{entry.remark}</p>
          {Array.from(new Set(entry.imageUrls))
            .filter((url) => url.startsWith("/uploads/checkin/"))
            .map((url, index) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                凭证 {index + 1}{" "}
              </a>
            ))}
        </div>
      ))}
      {evidence.data && evidence.data.total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={evidence.data.total}
          onChange={(nextPage, nextSize) => setPagination({ page: nextPage, pageSize: nextSize })}
        />
      )}
    </div>
  );
}

export default function Attendance({ appeals = false }: { appeals?: boolean }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number>();
  const [action, setAction] = useState<ActionSpec | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const closed = appeals && showClosed;
  const resource = appeals ? "provider-appeals" : "cancel-reviews";
  const queue = useList<Review>(resource, {
    page,
    page_size: 20,
    attendance: appeals ? undefined : true,
    status: closed ? "closed" : undefined,
  });
  const role = useAuth((state) => state.user?.adminRole);
  const canDecide = role === "finance" || role === "super_admin";
  function decide(row: Review, absent: boolean, confirmService = false) {
    const makeup = row.caseType === "ATTENDANCE_REVIEW" || confirmService;
    setAction({
      title: makeup ? "认定有效工时" : absent ? "确认未到岗" : "驳回未到岗申请",
      target: `订单 #${row.orderId} · 班次 #${row.orderSlotId}`,
      method: "POST",
      path: adminPath(`cancel-reviews/${row.id}/decision`),
      fields: [
        { key: "reason", label: "核查依据", required: true, type: "textarea" },
        ...(makeup
          ? [{ key: "minutes", label: "有效分钟", type: "number" as const, required: true }]
          : []),
      ],
      validate: ({ minutes }): Record<string, string> => {
        if (makeup && (!/^\d+$/.test(minutes) || Number(minutes) < 1 || Number(minutes) > 1440))
          return { minutes: "请输入 1 至 1440 的整数" };
        return {};
      },
      build: ({ reason, minutes }) => ({
        version: row.version,
        reason,
        decision: absent && !makeup ? "approve" : "reject",
        confirmedMinutes: makeup ? Number(minutes) : 0,
      }),
      after: () => {
        void queue.refetch();
      },
    });
  }
  return (
    <section>
      <h1>{appeals ? "服务者申述" : "出勤核查"}</h1>
      <div className="actions">
        {appeals &&
          [
            { label: "待核查", value: false },
            { label: "已裁定", value: true },
          ].map(({ label, value }) => (
            <Button
              key={label}
              variant={closed === value ? "default" : "ghost"}
              aria-pressed={closed === value}
              onClick={() => {
                if (closed === value) return;
                setPage(1);
                setSelected(undefined);
                setShowClosed(value);
              }}
            >
              {label}
            </Button>
          ))}
        <Button onClick={() => queue.refetch()}>刷新</Button>
      </div>
      {queue.isPending && <p>正在加载案件</p>}
      {queue.isError && <p role="alert">案件加载失败</p>}
      {queue.data?.total === 0 && <p>{closed ? "暂无已裁定案件" : "暂无待核查案件"}</p>}
      {queue.data?.items?.map((row) => (
        <Card key={row.id}>
          <h2>
            {appeals
              ? row.kind === "SETTLEMENT"
                ? "结算申述"
                : "取消班次申述"
              : row.caseType === "NO_SHOW_REVIEW"
                ? "未到岗核查"
                : "逾期漏卡核查"}{" "}
            #{row.id}
          </h2>
          <p>
            {closed ? (
              <Link to={`/orders/${row.orderId}`}>订单 #{row.orderId}</Link>
            ) : (
              `订单 #${row.orderId}`
            )}{" "}
            · 班次 #{row.orderSlotId}
          </p>
          <p>{row.reason}</p>
          {appeals && (
            <p>
              {row.claimCents == null
                ? "存量案件，缺少申请金额快照"
                : row.claimCents === 0
                  ? "无赔付申请"
                  : `申请赔付 ${money(row.claimCents / 100)}`}
            </p>
          )}
          {appeals &&
            !closed &&
            !row.payment &&
            (row.claimCents ?? 0) > 0 &&
            !row.fundsNeedReview &&
            (row.compensationLimitCents != null &&
            row.slotEscrowCents != null &&
            row.orderEscrowCents != null ? (
              <p>
                托管核对上限 {money(row.compensationLimitCents / 100)} · 班次未占用托管{" "}
                {money(row.slotEscrowCents / 100)} · 整单未占用托管{" "}
                {money(row.orderEscrowCents / 100)}
              </p>
            ) : (
              <p>托管余款待核对。</p>
            ))}
          {appeals && !closed && !row.payment && !row.fundsNeedReview && row.settlementPreview && (
            <div>
              <p>按赔付上限试算，供核对</p>
              <p>试算赔付 {money(row.settlementPreview.compensationCents / 100)}</p>
              <p>班次结算金额 {money(row.settlementPreview.settlementGrossCents / 100)}</p>
              <p>服务费 {money(row.settlementPreview.feeCents / 100)}</p>
              <p>服务者预计结算 {money(row.settlementPreview.providerNetCents / 100)}</p>
              <p>未服务预计退款 {money(row.settlementPreview.unservedRefundCents / 100)}</p>
            </div>
          )}
          {closed ? (
            <>
              {row.decision && <p>{appealDecisionLabels[row.decision]}</p>}
              <p>裁定时间 {dateText(row.decidedAt)}</p>
              {row.finding && <p>裁定依据 {row.finding}</p>}
            </>
          ) : row.dataException ? (
            <>
              <p>时限待人工核对，班次和资金保持冻结</p>
              <Link to="/rework-reviews">查看订单时限核查</Link>
            </>
          ) : (
            <>
              {appeals && row.fundsNeedReview && <p>班次资金待核对，当前不可裁定。</p>}
              <p>
                {!appeals && (row.ownerId ? `负责人 #${row.ownerId} · ` : "待领取 · ")}
                {row.seniorReview ? "高级人工核查" : "平台核查"}
              </p>
              {row.evidenceDeadline && <p>补证截止 {dateText(row.evidenceDeadline)}</p>}
            </>
          )}
          {appeals && !closed && (
            <AppealPaymentActions
              row={row}
              readOnly={row.dataException}
              onAction={setAction}
              onRefresh={() => {
                void queue.refetch();
              }}
            />
          )}
          <div className="actions">
            <Button
              variant="ghost"
              aria-expanded={selected === row.id}
              onClick={() => setSelected(selected === row.id ? undefined : row.id)}
            >
              查看补证
            </Button>
            {!appeals && !row.dataException && !row.ownerId && (
              <Button
                onClick={() =>
                  setAction({
                    title: "领取案件",
                    path: adminPath(`cancel-reviews/${row.id}/claim`),
                    method: "POST",
                    target: `案件 #${row.id}`,
                    after: () => {
                      void queue.refetch();
                    },
                  })
                }
              >
                领取案件
              </Button>
            )}
            {appeals &&
              !closed &&
              !row.payment &&
              canDecide &&
              !row.fundsNeedReview &&
              evidenceWindowClosed(row) && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    setAction({
                      title: "驳回申述",
                      method: "POST",
                      path: adminPath(`provider-appeals/${row.id}/reject`),
                      body: { version: row.version },
                      fields: [
                        { key: "reason", label: "裁定依据", type: "textarea", required: true },
                      ],
                      after: () => {
                        void queue.refetch();
                      },
                    })
                  }
                >
                  驳回申述
                </Button>
              )}
            {appeals &&
              !closed &&
              !row.payment &&
              canDecide &&
              !row.fundsNeedReview &&
              row.canSupportWithoutCompensation &&
              evidenceWindowClosed(row) && (
                <Button
                  onClick={() =>
                    setAction({
                      title: "支持申述并恢复履约",
                      method: "POST",
                      path: adminPath(`provider-appeals/${row.id}/support`),
                      body: { version: row.version },
                      fields: [
                        { key: "reason", label: "裁定依据", type: "textarea", required: true },
                      ],
                      after: () => {
                        void queue.refetch();
                      },
                    })
                  }
                >
                  支持申述并恢复履约
                </Button>
              )}
            {!appeals && row.ownerId && canDecide && evidenceWindowClosed(row) && (
              <>
                <Button onClick={() => decide(row, true)}>
                  {row.caseType === "NO_SHOW_REVIEW" ? "确认未到岗" : "认定有效工时"}
                </Button>
                {row.caseType === "NO_SHOW_REVIEW" && (
                  <>
                    {!!row.evidenceCount && (
                      <Button onClick={() => decide(row, false, true)}>核对补卡并认定工时</Button>
                    )}
                    <Button variant="ghost" onClick={() => decide(row, false)}>
                      驳回申请
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
          {selected === row.id && (
            <ReviewEvidence key={resource} caseId={row.id} resource={resource} />
          )}
        </Card>
      ))}
      <div className="actions">
        <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
          上一页
        </Button>
        <Button disabled={page * 20 >= (queue.data?.total ?? 0)} onClick={() => setPage(page + 1)}>
          下一页
        </Button>
      </div>
      {action && <ActionDialog spec={action} onClose={() => setAction(null)} />}
    </section>
  );
}
