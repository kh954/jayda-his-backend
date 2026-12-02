# Error codes (one shape for every service)

**Owner:** first developer. Add a code here before using it in any service.

## Response body

```json
{
  "statusCode": 422,
  "code": "BUSINESS_RULE",
  "reason": "INSUFFICIENT_STOCK",
  "message": "Not enough stock to issue line 2",
  "details": { "lineId": "..." },
  "correlationId": "same value as the X-Request-Id header"
}
```

`code` is the family and is always one of the list below. `reason` is optional and gives the specific rule. `details` is optional and may be null. Never put stack traces or database messages in the response.

## Codes

| HTTP | code | When |
|---|---|---|
| 401 | UNAUTHENTICATED | No token, bad token, expired token |
| 403 | FORBIDDEN | Valid token, missing permission |
| 400 | VALIDATION_FAILED | Body or query does not match the DTO. `details` lists the fields |
| 404 | NOT_FOUND | The record does not exist |
| 409 | CONFLICT | Version mismatch, duplicate unique value, idempotency key reused with a different request |
| 422 | BUSINESS_RULE | A rule of the domain says no (see reasons) |
| 500 | INTERNAL | Unexpected error. Logged with the correlationId |

## Reasons (add yours here)

| reason | used with | Meaning |
|---|---|---|
| VERSION_STALE | 409 CONFLICT | `version` in the request is older than the stored row |
| IDEMPOTENCY_MISMATCH | 409 CONFLICT | Same `Idempotency-Key`, different request body |
| DUPLICATE | 409 CONFLICT | Unique value already exists |
| INVALID_STATE | 422 BUSINESS_RULE | The record is in a status that doesn't allow this action |
| INSUFFICIENT_STOCK | 422 BUSINESS_RULE | Inventory: cannot cover the quantity |
| BATCH_EXPIRED | 422 BUSINESS_RULE | Inventory: only expired batches available |
| CONTROLLED_WITNESS_REQUIRED | 422 BUSINESS_RULE | Controlled item without a witness |
