'use strict';
/**
 * Minimal react-window stub for the root Jest environment.
 *
 * The root test runner does not install frontend/node_modules, so components
 * that import react-window would fail to resolve. This stub replaces
 * FixedSizeList / VariableSizeList with simple pass-through wrappers that
 * render all items directly — correct enough for unit tests that assert on
 * DOM content rather than scroll behaviour.
 */
const React = require('react');

function FixedSizeList({ children: Row, itemCount, itemData, height, itemSize, width, style, overscanCount: _o, ...rest }, ref) {
  const items = [];
  for (let i = 0; i < itemCount; i++) {
    items.push(
      React.createElement(Row, {
        key: i,
        index: i,
        style: { height: itemSize, width: '100%' },
        data: itemData,
      })
    );
  }
  return React.createElement('div', { role: 'list', style: { height, width, ...style }, ref, ...rest }, items);
}
FixedSizeList.displayName = 'FixedSizeList';
const FixedSizeListWithRef = React.forwardRef(FixedSizeList);
FixedSizeListWithRef.displayName = 'FixedSizeList';

function VariableSizeList({ children: Row, itemCount, itemData, height, estimatedItemSize, width, style, overscanCount: _o, ...rest }, ref) {
  const items = [];
  for (let i = 0; i < itemCount; i++) {
    items.push(
      React.createElement(Row, {
        key: i,
        index: i,
        style: { height: estimatedItemSize || 52, width: '100%' },
        data: itemData,
      })
    );
  }
  return React.createElement('div', { role: 'list', style: { height, width, ...style }, ref, ...rest }, items);
}
VariableSizeList.displayName = 'VariableSizeList';
const VariableSizeListWithRef = React.forwardRef(VariableSizeList);
VariableSizeListWithRef.displayName = 'VariableSizeList';

module.exports = { FixedSizeList: FixedSizeListWithRef, VariableSizeList: VariableSizeListWithRef };
