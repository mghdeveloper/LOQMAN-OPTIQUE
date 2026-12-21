export type PermissionOverride = { code: string; granted: boolean };

export function resolveEffectivePermissions(
  rolePermissions: Iterable<string>,
  overrides: Iterable<PermissionOverride>,
) {
  const permissions = new Set(rolePermissions);
  for (const override of overrides) {
    if (override.granted) permissions.add(override.code);
    else permissions.delete(override.code);
  }
  return permissions;
}
