import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, copyName } from '../app/store.js';
import { createNode } from '../core/schema.js';
import { makeProject } from './helpers.js';

describe('duplicating', () => {
  test('copies are numbered, never "copy copy copy", so exported class names stay readable', () => {
    const link = createNode('text', { name: 'Nav link', props: { html: 'A' } });
    const store = createStore(makeProject([createNode('container', { name: 'Links', children: [link] })]));
    store.duplicate([link.id]);
    store.duplicate(store.selection);
    store.duplicate(store.selection);
    const names = store.project.pages[0].root.children[0].children.map((n) => n.name);
    assert.deepEqual(names.sort(), ['Nav link', 'Nav link 2', 'Nav link 3', 'Nav link 4']);
  });

  test('a copy takes the first free number among its siblings', () => {
    const siblings = [{ name: 'Card' }, { name: 'Card 2' }, { name: 'Card 4' }];
    assert.equal(copyName(siblings, 'Card'), 'Card 3');
    assert.equal(copyName(siblings, 'Card 2 copy'), 'Card 3');
  });
});
