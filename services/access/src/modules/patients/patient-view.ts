import type { Patient } from '../../generated/prisma/client';
import { ageInYears, formatDateOnly } from '../../common/utils/date-only';
import { iso } from '../../common/utils/query';
import type { PatientResponseDto } from './dto/patients.dto';

/**
 * Turns a database row into the JSON the API returns.
 * Why not return the row directly? The row has `rowVersion` (API name: `version`),
 * Date objects (API wants text), and later may hold fields we must not expose.
 */
export function toPatientView(row: Patient, today: Date = new Date()): PatientResponseDto {
  return {
    id: row.id,
    mrn: row.mrn,
    fullNameAr: row.fullNameAr,
    fullNameEn: row.fullNameEn,
    nationalId: row.nationalId,
    birthDate: row.birthDate ? formatDateOnly(row.birthDate) : null,
    age: row.birthDate ? ageInYears(row.birthDate, today) : null,
    sex: row.sex,
    nationality: row.nationality,
    religion: row.religion,
    maritalStatus: row.maritalStatus,
    bloodGroup: row.bloodGroup,
    phone: row.phone,
    whatsapp: row.whatsapp,
    email: row.email,
    address: row.address,
    governorate: row.governorate,
    occupation: row.occupation,
    referralSource: row.referralSource,
    status: row.status,
    mergedIntoId: row.mergedIntoId,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    version: row.rowVersion,
  };
}
