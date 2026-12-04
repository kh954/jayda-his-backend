/** The claims inside the token (team contract, point 6). */
export interface AuthUser {
  /** user account id */
  sub: string;
  /** staff id, or null for non-staff accounts */
  staffId: string | null;
  roles: string[];
  /** permission codes such as inventory.item.read */
  permissions: string[];
}
