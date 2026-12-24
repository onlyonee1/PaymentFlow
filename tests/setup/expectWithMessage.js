'use strict';

/**
 * Jest setup — patch expect() to accept an optional failure message as the
 * second argument, matching the Vitest/newer-testing-library convention.
 *
 * Usage: expect(value, 'message if failing').toBe(expected)
 *
 * Without this patch, Jest 29 throws "Expect takes at most one argument."
 * whenever a second argument is passed.  This setup file replaces the global
 * expect with a thin wrapper that discards the message on the happy path and
 * prepends it to the error on failure.
 */

const originalExpect = global.expect;

function expectWithMessage(actual, message) {
  const matchers = originalExpect(actual);
  if (!message) return matchers;

  // Wrap each matcher so it surfaces the custom message on failure.
  return new Proxy(matchers, {
    get(target, prop) {
      const value = target[prop];
      if (prop === 'not') {
        return new Proxy(value, {
          get(notTarget, notProp) {
            const notValue = notTarget[notProp];
            if (typeof notValue !== 'function') return notValue;
            return (...args) => {
              try {
                return notValue.apply(notTarget, args);
              } catch (err) {
                err.message = `${message}\n\n${err.message}`;
                throw err;
              }
            };
          },
        });
      }
      if (typeof value !== 'function') return value;
      return (...args) => {
        try {
          return value.apply(target, args);
        } catch (err) {
          err.message = `${message}\n\n${err.message}`;
          throw err;
        }
      };
    },
  });
}

// Copy all static properties (extend, anything, etc.) from the original.
Object.assign(expectWithMessage, originalExpect);

global.expect = expectWithMessage;
