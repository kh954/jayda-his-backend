# Reference register (cross-service ID columns)

**Owner:** each developer maintains the rows of their own services. **Rule:** whenever you add a column that points to another service, add it here **in the same pull request**. These columns are plain UUIDs with **no foreign key**. This list is the main input of the integration phase.

In this phase a service accepts the ID as given. Checking that it exists happens during integration. Test with the IDs in `seed-identities.md`.

| From service | Columns | Points to |
|---|---|---|
| platform | `break_glass_grant.patient_id` | access.patient |
| platform | `opt_in.patient_id`, `notification.recipient_id` (when recipient_type = PATIENT) | access.patient |
| platform | `rendered_document.subject_id` (with `subject_type`) | the calling service's record (stay, appointment, invoice, ...) |
| access | `visit.specialty_id` | outpatient.specialty |
| access | `visit.attending_staff_id` | platform.staff |
| access | `visit.payer_contract_id`, `visit.price_tier_id`, `room_type.price_tier_id`, `stay.package_id` | billing contract, tier, tier, package |
| access | `visit.appointment_id` | outpatient.appointment |
| access | `visit.ivf_cycle_id`, `visit.pregnancy_episode_id` | fertility.ivf_cycle, clinical.pregnancy_episode |
| access | `bed_status_event.by_user_id`, `patient_merge_log.merged_by` | platform user account |
| outpatient | `doctor_profile.staff_id`, `appointment.booked_by` | platform staff, user account |
| outpatient | `doctor_clinic.fee_service_id`, `followup_fee_service_id`, `appointment_type.fee_service_id` | billing.service_catalog |
| outpatient | `appointment.patient_id`, `queue_entry.patient_id`, `waitlist_entry.patient_id` | access.patient |
| outpatient | `appointment.ivf_cycle_id`, `appointment.ivf_stage_id` | fertility cycle and stage |
| outpatient | `schedule_exception.created_by`, `waitlist_entry.created_by`, `slot.held_by`, `appointment_event.by` | platform.user_account |
| clinical | `clinical_encounter.patient_id`, `visit_id`, `pregnancy_episode.patient_id`, `surgical_case.patient_id`, newborn patient columns | access.patient, access.visit |
| clinical | author, attending, team, given-by and witness staff columns | platform.staff |
| clinical | `medication_order.item_id`, `patient_item_usage.item_id`, `kit_id`, `store_id`, `batch_id`, `medication_administration.batch_id` | inventory item, kit, store, batch |
| clinical | `clinical_result.file_id`, `form_signature.signature_file_id`, `newborn.footprint_file_id` | platform.file_object |
| fertility | `ivf_cycle.couple_id`, patient ids, `ivf_stage.visit_id`, `semen_analysis.male_patient_id` | access couple, patient, visit |
| fertility | `ivf_cycle.package_id`, `ivf_stage.billing_service_id` | billing package, service |
| fertility | lead, performed-by, witnessed-by staff columns | platform.staff |
| inventory | `dispense_voucher.patient_id`, `visit_id`, `controlled_drug_log.patient_id` | access patient, visit |
| inventory | `dispense_voucher.issued_by`, `dispense_voucher.received_by`, `controlled_drug_log.witness_id` | platform.staff (to confirm with platform owner) |
| inventory | `stock_ledger.entered_by`, `goods_receipt.received_by`, `dispense_voucher.cancelled_by` | platform.user_account (to confirm with platform owner) |
| inventory (backlog) | `requisition.requested_by`, `approved_by`, `received_by` | platform staff or user account (to confirm with platform owner) |
| billing | `patient_account.patient_id`, `visit_id`, `ivf_cycle_id` | access patient and visit, fertility cycle |
| billing | `price_list_item.item_id`, `pricing_rule.item_id`, `charge.item_id`, `item_cost_snapshot.item_id` | inventory.item |
| billing | `supplier_invoice.supplier_id` | inventory.supplier |
| billing | `doctor_fee_accrual.case_id`, `cashier_shift.cashier_staff_id`, accrual `staff_id` | clinical.surgical_case, platform.staff |
| or-scheduling (dormant) | patient, surgeon columns | access.patient, platform.staff |
