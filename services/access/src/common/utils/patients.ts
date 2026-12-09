import { businessRule, notFound } from '../errors/app.exception';

/** Anything with `patient.findUnique` (the Prisma client or a transaction client). */
interface PatientReader {
  patient: {
    findUnique(args: { where: { id: string } }): Promise<{ id: string; status: string; mergedIntoId: string | null; sex: string } | null>;
  };
}

/**
 * Loads a patient that other records are about to point at.
 * 404 when it does not exist. A MERGED patient is rejected (422 INVALID_STATE): new records must go to the record it was merged into.
 */
export async function requireLivePatient(db: PatientReader, id: string) {
  const p = await db.patient.findUnique({ where: { id } });
  if (!p) throw notFound('Patient', id);
  if (p.status === 'MERGED') {
    throw businessRule('INVALID_STATE', 'This patient was merged into another record. Use the record it was merged into', {
      patientId: id,
      mergedIntoId: p.mergedIntoId,
    });
  }
  return p;
}
