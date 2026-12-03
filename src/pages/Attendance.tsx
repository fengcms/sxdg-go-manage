import { useState } from "react";
import { adminPath, useList } from "../api/admin";
import { ActionDialog, type ActionSpec } from "../components/feedback/ActionDialog";
import { Button, Card } from "../components/ui";
import { dateText } from "../lib/utils";
import { useAuth } from "../store/auth";

interface Review {
  id: number;
  orderId: number;
  orderSlotId: number;
  caseType: string;
  kind?: "SETTLEMENT" | "CANCEL_BENCH";
  version: number;
  reason: string;
  ownerId?: number;
  seniorReview: boolean;
  evidenceDeadline: string;
}
interface Evidence {
  id: number;
  submittedBy: number;
  remark: string;
  imageUrls: string[];
  createdAt: string;
}

export default function Attendance({ appeals = false }: { appeals?: boolean }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number>();
  const [action, setAction] = useState<ActionSpec | null>(null);
  const resource = appeals ? "provider-appeals" : "cancel-reviews";
  const queue = useList<Review>(resource, {
    page,
    page_size: 20,
    attendance: appeals ? undefined : true,
  });
  const evidence = useList<Evidence>(
    `${resource}/${selected}/evidence`,
    { page_size: 100 },
    !!selected,
  );
  const role = useAuth((state) => state.user?.adminRole);
  const canDecide = role === "finance" || role === "super_admin";
  function decide(row: Review, attended: boolean) {
    const makeup = row.caseType === "ATTENDANCE_REVIEW";
    setAction({
      title: makeup ? "认定有效工时" : attended ? "确认未到岗" : "驳回未到岗申请",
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
        decision: attended && !makeup ? "approve" : "reject",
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
      <Button onClick={() => queue.refetch()}>刷新</Button>
      {queue.isPending && <p>正在加载案件</p>}
      {queue.isError && <p role="alert">案件加载失败</p>}
      {queue.data?.total === 0 && <p>暂无待核查案件</p>}
      {queue.data?.items.map((row) => (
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
            订单 #{row.orderId} · 班次 #{row.orderSlotId}
          </p>
          <p>{row.reason}</p>
          <p>
            {!appeals && (row.ownerId ? `负责人 #${row.ownerId} · ` : "待领取 · ")}
            {row.seniorReview ? "高级人工核查" : "平台核查"}
          </p>
          <p>补证截止 {dateText(row.evidenceDeadline)}</p>
          <div className="actions">
            <Button
              variant="ghost"
              onClick={() => setSelected(selected === row.id ? undefined : row.id)}
            >
              查看补证
            </Button>
            {!appeals && !row.ownerId && (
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
            {appeals && canDecide && Date.now() >= Date.parse(row.evidenceDeadline) && (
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
            {!appeals &&
              row.ownerId &&
              canDecide &&
              Date.now() >= Date.parse(row.evidenceDeadline) && (
                <>
                  <Button onClick={() => decide(row, true)}>
                    {row.caseType === "NO_SHOW_REVIEW" ? "确认未到岗" : "认定有效工时"}
                  </Button>
                  {row.caseType === "NO_SHOW_REVIEW" && (
                    <Button variant="ghost" onClick={() => decide(row, false)}>
                      驳回申请
                    </Button>
                  )}
                </>
              )}
          </div>
          {selected === row.id && (
            <div>
              {evidence.isPending && <p>正在加载补证</p>}
              {evidence.isError && <p role="alert">补证加载失败</p>}
              {evidence.data?.total === 0 && <p>暂无补证</p>}
              {evidence.data?.items.map((entry) => (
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
            </div>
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
