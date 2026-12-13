import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultDocument} from '../src/editor-model.ts';
import {originalPreviewDocument,previewStep} from '../src/result-preview-model.ts';

test('original comparison removes presentation without changing the edited document or its layout rules',()=>{
  const source=createDefaultDocument();
  source.frame.canvasRatio=1;
  const before=structuredClone(source);
  const result=originalPreviewDocument(source);
  assert.equal(result.frame.paddingX,0);assert.equal(result.frame.paddingY,0);assert.equal(result.frame.shadow,0);assert.equal(result.frame.radius,0);
  assert.equal(result.frame.canvasRatio,undefined);
  assert.equal(result.layers.length,0);assert.equal(result.distributions,undefined);assert.equal(result.alignments,undefined);
  assert.ok(Object.values(result.regions).every(region=>!region.enabled&&region.extra===0));
  assert.deepEqual(source,before);
});

test('preview navigation follows the batch order, stops at its ends and handles empty batches',()=>{
  const photos=[{id:'c'},{id:'a'},{id:'b'}];
  assert.equal(previewStep(photos,'c',1),'a');assert.equal(previewStep(photos,'a',-1),'c');
  assert.equal(previewStep(photos,'c',-1),'c');assert.equal(previewStep(photos,'b',1),'b');
  assert.equal(previewStep([],'missing',1),'missing');
});
