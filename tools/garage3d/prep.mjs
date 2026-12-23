// Usage: node prep.mjs <CarConcept.gltf from Khronos glTF-Sample-Assets> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, weld, meshopt, textureCompress, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(process.argv[2]);
const root = doc.getRoot();
// drop variants extension (keep default materials)
for (const ext of root.listExtensionsUsed()) if (ext.extensionName === 'KHR_materials_variants') ext.dispose();
// remove Khronos logo: drop it as emissive everywhere, replace plate texture
const logo = root.listTextures().find(t => (t.getURI() || '').includes('Khronos_C'));
const plate = doc.createTexture('CartunezPlate').setImage(fs.readFileSync(new URL('./plate.png', import.meta.url))).setMimeType('image/png').setURI('plate.png');
for (const m of root.listMaterials()) {
  if (m.getEmissiveTexture() === logo) { m.setEmissiveTexture(null); m.setEmissiveFactor([0, 0, 0]); }
  if (m.getBaseColorTexture() === logo) m.setBaseColorTexture(plate);
}
logo.dispose();
await doc.transform(dedup(), prune(), weld());
for (const mesh of root.listMeshes()) {
  const nm = mesh.getName();
  const keep = /^Body(?!WindshieldWipers$)/.test(nm) && !/Wipers/.test(nm);
  if (keep) continue;
  for (const p of mesh.listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: 0.3, error: 0.0006 });
}
await doc.transform(prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
console.log(root.listTextures().map(t => t.getName() + ' ' + t.getMimeType() + ' ' + (t.getImage()||[]).length).join('\n'));
await io.write(process.argv[3], doc);
console.log('size', fs.statSync(process.argv[3]).size);
