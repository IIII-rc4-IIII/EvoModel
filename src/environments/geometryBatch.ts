import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface BatchBucket {
  material: THREE.Material;
  receiveShadow: boolean;
  geometries: THREE.BufferGeometry[];
}

const _tmpMatrix = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpPos = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();
const _tmpScale = new THREE.Vector3();

/**
 * Collects static geometry instances grouped by material + shadow-receive flag
 * and merges each bucket into a single draw call.
 */
export class StaticGeometryBatcher {
  private readonly buckets = new Map<string, BatchBucket>();
  private readonly matIds = new WeakMap<THREE.Material, number>();
  private nextMatId = 1;

  private getMaterialKey(mat: THREE.Material, receiveShadow: boolean): string {
    let id = this.matIds.get(mat);
    if (id === undefined) {
      id = this.nextMatId++;
      this.matIds.set(mat, id);
    }
    return `${id}:${receiveShadow ? 1 : 0}`;
  }

  public add(
    sourceGeom: THREE.BufferGeometry,
    material: THREE.Material,
    matrix: THREE.Matrix4,
    receiveShadow = false,
  ): void {
    const key = this.getMaterialKey(material, receiveShadow);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { material, receiveShadow, geometries: [] };
      this.buckets.set(key, bucket);
    }

    // Normalize to non-indexed with position, normal, uv so mergeGeometries never mismatches
    const g = sourceGeom.index ? sourceGeom.toNonIndexed() : sourceGeom.clone();
    g.applyMatrix4(matrix);
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip any extra attributes that might not exist on all geometries in a bucket
    for (const attrName of Object.keys(g.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        g.deleteAttribute(attrName);
      }
    }
    bucket.geometries.push(g);
  }

  public addTRS(
    sourceGeom: THREE.BufferGeometry,
    material: THREE.Material,
    pos: [number, number, number],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
    receiveShadow = false,
  ): void {
    _tmpPos.set(pos[0], pos[1], pos[2]);
    _tmpEuler.set(rot[0], rot[1], rot[2]);
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpScale.set(scale[0], scale[1], scale[2]);
    _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
    this.add(sourceGeom, material, _tmpMatrix, receiveShadow);
  }

  public flushInto(target: THREE.Object3D): void {
    for (const bucket of this.buckets.values()) {
      if (bucket.geometries.length === 0) continue;
      const merged =
        bucket.geometries.length === 1
          ? bucket.geometries[0]
          : mergeGeometries(bucket.geometries, false);
      if (bucket.geometries.length > 1) {
        for (const g of bucket.geometries) {
          g.dispose();
        }
      }
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.receiveShadow = bucket.receiveShadow;
      target.add(mesh);
    }
    this.buckets.clear();
  }
}
