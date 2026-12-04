import { useState } from "react";
import { Link } from "react-router-dom";
import { adminPath, useList } from "../../api/admin";
import { dateText } from "../../lib/utils";
import { ActionDialog, type ActionSpec } from "../feedback/ActionDialog";
import { State } from "../feedback/State";
import { Button, Card } from "../ui";
import { DataTable, Pagination } from "./DataTable";

interface NoticeFailure {
  id: number;
  source: "dispatch" | "inbox" | "preflight";
  attempt: number;
  channel: "wechat" | "sms" | "station";
  event: string;
  state: "delivery_failed" | "retry_overdue" | "dispatch_unknown" | "preflight_failed";
  orderId?: number;
  applicationId?: number;
  requirementId?: number;
  reference: string;
  observedAt: string;
}

const channels = { wechat: "微信", sms: "短信", station: "站内" };
const states = {
  delivery_failed: "触达失败",
  retry_overdue: "短信补投超时",
  dispatch_unknown: "派发结果待核对",
  preflight_failed: "发送准备失败",
};

function reference(row: NoticeFailure) {
  if (row.reference) return row.reference;
  if (row.requirementId) return `岗位 #${row.requirementId}`;
  return row.applicationId ? `申请 #${row.applicationId}` : `派发 #${row.id}`;
}

export function OrderNoticeFailures() {
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [action, setAction] = useState<ActionSpec | null>(null);
  const queue = useList<NoticeFailure>("order-notice-failures", { page, page_size: pageSize });
  const total = queue.data?.total;

  function review(row: NoticeFailure) {
    setAction({
      title: "登记通知核对结果",
      target: reference(row),
      path: adminPath(`order-notice-failures/${row.id}/review`),
      method: "POST",
      body: { source: row.source, attempt: row.attempt },
      fields: [{ key: "reason", label: "核对说明", required: true, type: "textarea" }],
      validate: ({ reason }): Record<string, string> =>
        [...reason.trim()].length > 255 ? { reason: "最多 255 个字符" } : {},
      after: () => {
        if (page > 1 && queue.data?.items.length === 1) setPage(page - 1);
      },
    });
  }

  return (
    <Card className="list-card">
      <div className="list-toolbar">
        <h2 className="section-heading">订单通知异常{total ? ` · ${total} 条待核对` : ""}</h2>
        <div className="actions">
          <Button
            variant="ghost"
            size="sm"
            disabled={queue.isFetching}
            onClick={() => void queue.refetch()}
          >
            刷新
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "收起" : "查看异常"}
          </Button>
        </div>
      </div>
      {(expanded || queue.isError) && (
        <State
          loading={queue.isLoading}
          error={queue.error}
          empty={queue.data?.items.length === 0}
          retry={() => void queue.refetch()}
        >
          {queue.data && expanded && (
            <DataTable
              rows={queue.data.items}
              rowKey={(row) => `${row.source}:${row.id}:${row.attempt}`}
              columns={[
                {
                  key: "source",
                  label: "订单 / 岗位 / 申请",
                  render: (row) =>
                    row.orderId ? (
                      <Link to={`/orders/${row.orderId}`}>
                        {row.reference || `订单 #${row.orderId}`}
                      </Link>
                    ) : (
                      reference(row)
                    ),
                },
                { key: "event", label: "事件", render: (row) => row.event },
                { key: "channel", label: "渠道", render: (row) => channels[row.channel] },
                { key: "state", label: "异常", render: (row) => states[row.state] },
                { key: "attempt", label: "尝试次数", render: (row) => row.attempt },
                { key: "time", label: "记录时间", render: (row) => dateText(row.observedAt) },
                {
                  key: "review",
                  label: "操作",
                  render: (row) => (
                    <Button size="sm" variant="outline" onClick={() => review(row)}>
                      登记核对
                    </Button>
                  ),
                },
              ]}
            />
          )}
        </State>
      )}
      {expanded && total !== undefined && total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onChange={(p, size) => {
            setPage(p);
            setPageSize(size);
          }}
        />
      )}
      {action && <ActionDialog spec={action} onClose={() => setAction(null)} />}
    </Card>
  );
}
