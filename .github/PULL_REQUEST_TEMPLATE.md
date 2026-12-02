## Summary
- Service:
- Endpoint / Change:

## Checklist (Definition of Done)
- [ ] Route follows the conventions (plural kebab-case, right status codes)
- [ ] DTO validates input; response class is returned (not a Prisma object)
- [ ] Guard checks the token and the permission code
- [ ] Business rules in the service; multi-step writes in one transaction
- [ ] Writes also insert an audit_event and an outbox_event where the contract requires
- [ ] Creating POSTs honour Idempotency-Key; updates honour version (409 on mismatch)
- [ ] Errors use the single error body with a stable code/reason
- [ ] Swagger: summary, description, permission, examples, all error responses
- [ ] Jest tests: success, each rule, each error case
- [ ] Postman request + tests saved; openapi.json re-exported
- [ ] Lint and tests pass