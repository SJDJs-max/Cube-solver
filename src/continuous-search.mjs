import { createTargetSearch } from './search-session.mjs';
import { solveTargetAware } from './search-planner.mjs';

// Both entry points use the same stack owner. A retained ordinary session is
// passed by the worker; a cold extreme run performs ordinary work once first.
export function createContinuousSearch(scramble, tables, color, options = {}) {
  if (options.session) return options.session.setExtreme().resume();
  if (options.bootstrap !== false) {
    const reply = solveTargetAware(scramble, tables, color, options);
    const session = reply.session;
    session.setBootstrap(reply.diagnostics.ms, reply.diagnostics.nodes);
    return session.setExtreme();
  }
  return createTargetSearch(scramble, tables, color, options).setExtreme();
}
