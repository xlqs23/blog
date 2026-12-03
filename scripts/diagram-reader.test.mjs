import assert from 'node:assert/strict';
import test from 'node:test';
import { validateDiagramSource } from '../src/lib/diagram-reader.mjs';

test('ordinary trees and state diagrams remain local text input', () => {
  const tree = 'flowchart TD\n  root((开始)) -->|a| A((a))\n  root -->|b| B([b / ab])\n  A -->|b| B';
  assert.equal(validateDiagramSource(`\n${tree}\n`), tree);
  assert.equal(validateDiagramSource('stateDiagram-v2\n  [*] --> A\n  A --> B: 字符 b'), 'stateDiagram-v2\n  [*] --> A\n  A --> B: 字符 b');
  assert.doesNotThrow(() => validateDiagramSource('flowchart LR\n A <--> B'));
});

test('configuration injection and external-resource diagram directives are refused', () => {
  for (const source of [
    '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\n A-->B',
    '---\nconfig:\n securityLevel: loose\n---\nflowchart LR\n A-->B',
    'flowchart LR\n A-->B\nclick A "https://example.com"',
    'flowchart LR\n A-->B;click A callback',
    'flowchart LR\n A@{ img: "https://example.com/tracker.png" }',
    'flowchart LR\n A@{ "img": "https://example.com/tracker.png" }',
    'flowchart LR\n A["<img src=x onerror=alert(1)>"]',
    'flowchart LR\n A-->B\nclassDef evil fill:url(https://example.com/a.svg)',
  ]) assert.throws(() => validateDiagramSource(source));
});

test('empty or overly large diagram source is refused without invoking renderer', () => {
  for (const source of ['', '   ', null, {}, 'x'.repeat(30_001)]) assert.throws(() => validateDiagramSource(source));
});
