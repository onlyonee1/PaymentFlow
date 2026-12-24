/**
 * Stub for react-window used in jest/jsdom tests.
 *
 * FixedSizeList is replaced with a plain <div> that renders all its children
 * directly (no virtualisation).  This is enough for unit/a11y tests that only
 * care about DOM structure, not virtualisation behaviour.
 */
'use strict';

const React = require('react');

function FixedSizeList({ children, itemCount, itemData, height, width, itemSize, ...rest }) {
  const items = [];
  for (let index = 0; index < (itemCount || 0); index++) {
    items.push(
      React.createElement('div', { key: index, style: { height: itemSize } },
        typeof children === 'function'
          ? children({ index, style: {}, data: itemData })
          : null
      )
    );
  }
  return React.createElement('div', { style: { height, width }, ...rest }, ...items);
}

module.exports = { FixedSizeList };
