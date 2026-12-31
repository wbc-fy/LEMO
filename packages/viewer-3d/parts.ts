import * as THREE from "three";

export interface PartRef {
  id: string;
  name: string;
  node: THREE.Object3D;
  base: THREE.Vector3;
  dir: THREE.Vector3;
}

export function collectParts(root: THREE.Object3D | null): PartRef[] {
  if (!root) return [];
  root.updateWorldMatrix(true, true);
  const overall = new THREE.Box3().setFromObject(root);
  if (overall.isEmpty()) return [];
  const localCenter = root.worldToLocal(overall.getCenter(new THREE.Vector3()));
  const parts: PartRef[] = [];
  for (const child of root.children) {
    const box = new THREE.Box3().setFromObject(child);
    if (box.isEmpty()) continue;
    const c = root.worldToLocal(box.getCenter(new THREE.Vector3()));
    const dir = c.clone().sub(localCenter);
    if (dir.length() < 1e-6) dir.set(0, 1, 0);
    else dir.normalize();
    parts.push({
      id: child.uuid,
      name: child.name || `零件 ${parts.length + 1}`,
      node: child,
      base: child.position.clone(),
      dir,
    });
  }
  return parts;
}
