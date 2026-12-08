/**
 * CULLING FOR WHAT'S INSTANCED ACROSS THE WHOLE CITY. One InstancedMesh of every palm, lamp or bin has one bounding
 * sphere round all of them, so it's never culled: every instance goes through every pass, behind the camera or not.
 * `splitByCell` cuts a static one into a mesh a cell (96 units), each culled on its own. For things that don't move once
 * placed (an instanced mesh whose matrices are changed later must stay whole).
 */
import * as THREE from 'three';

export const CELL = 96;

export function splitByCell(im: THREE.InstancedMesh, cell = CELL, min = 24): THREE.InstancedMesh[] {
  if (im.count < min) return [im];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const groups = new Map<string, number[]>();
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    const k = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
    const l = groups.get(k);
    if (l) l.push(i);
    else groups.set(k, [i]);
  }
  if (groups.size < 2) return [im];
  const c = new THREE.Color();
  const out: THREE.InstancedMesh[] = [];
  for (const list of groups.values()) {
    const part = new THREE.InstancedMesh(im.geometry, im.material, list.length);
    list.forEach((i, j) => {
      im.getMatrixAt(i, m);
      part.setMatrixAt(j, m);
      if (im.instanceColor) {
        im.getColorAt(i, c);
        part.setColorAt(j, c);
      }
    });
    part.name = im.name;
    part.castShadow = im.castShadow;
    part.receiveShadow = im.receiveShadow;
    part.renderOrder = im.renderOrder;
    part.userData = { ...im.userData };
    part.computeBoundingSphere();
    out.push(part);
  }
  // (its own instance buffers only: the geometry and the material are the parts')
  im.dispose();
  return out;
}
