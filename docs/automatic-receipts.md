# Automatic Read and Delivery Receipts

## Behavior

When automatic receipt options are enabled, incoming normalized `message` and `message_reply` events are passed through the shared listener callback. The callback dispatches the configured delivery/read receipt operations without blocking event delivery.

- `autoMarkRead: true`: calls `api.markAsRead(threadID, true)`.
- `autoMarkDelivery: true`: calls `api.markAsDelivered(threadID, messageID)`, when a message ID is present.
- Events without a thread ID are ignored.
- Receipt failures are best-effort and logged as warnings.
- Other event types (such as reactions) are not receipt-triggered.
- Bridged E2EE messages use the same callback and receipt path as ordinary incoming messages.

## Implementation

Receipt dispatch is centralized in `src/domains/realtime/listener.ts`. The parser (`src/domains/realtime/parse-delta.ts`) normalizes and forwards incoming messages but does not dispatch receipts independently, avoiding duplicate receipt calls.

Read receipts use the existing API command and capability selection. Depending on session capabilities, that command uses the MQTT `/mark_thread` publish path or the Page/Mercury HTTP path. MQTT publish completion indicates transport publish callback completion, not proof that Messenger UI read-state changed.

## Testing

The automatic receipt test covers option gating, missing thread IDs, warning behavior on mocked failures, normal listener dispatch, E2EE listener dispatch, and ignoring unrelated event types.

These automated tests do not prove that a real Facebook/Messenger account accepted or displayed the read receipt. Live account verification is still required.
