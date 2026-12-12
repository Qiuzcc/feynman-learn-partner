# Writing Good Tests

**Load this reference when:** writing or changing tests, adding mocks, or
adding cleanup/helper methods for tests.

## Overview

A test exists to catch a specific break. Two principles govern everything
here:

```
1. Every test names the break it catches
2. Every test exercises the real thing
```

Strict TDD produces both naturally: a test written first and watched
failing against real code has already proven it can fail, and only earns
a mock when the real dependency proves slow or external.

## Principle 1: Name the Break

Before writing the test body, answer: **what production change should
make this test fail — and is that change a bug or a decision?** A test
earns its place by catching a wrong branch, missing side effect, wrong
argument, boundary case, or broken contract.

**Derive expectations independently.** Use literals and hand-checked
fixtures; table-driven tests with literal `want` values are the preferred
shape. An expectation computed by the code under test — or its helpers —
passes no matter what that code does:

```typescript
// ❌ Mirror assertion: the same builder computes both sides — always true
const expected = buildSearchQuery({ tag: 'urgent' });
expect(buildSearchQuery({ tag: 'urgent' })).toBe(expected);

// ✅ Hand-derived literal
expect(buildSearchQuery({ tag: 'urgent' })).toBe('tag:"urgent"');
```

**No change detectors.** If only intentional decisions can fail a test —
a constant's value, exact message wording, private structure — it fires
on redesign and sleeps through bugs. Test the behavior that depends on
the decision: not `expect(MAX_RETRIES).toBe(5)` but "a failing call is
retried 5 times and the 6th attempt never happens."

**Behavior, not text.** Asserting that a script, skill, or config
contains an exact line proves only that the source is the source. Run
scripts against controlled inputs and assert outputs, side effects, or
exit codes. Documents that instruct agents are tested by the consuming
agent's behavior (superpowers:writing-skills); prose for humans earns no
test at all.

**Your code, not the framework.** Test the contract your code makes at
its boundaries — the route you register, the query you emit, the payload
you produce. Upstream mechanics are their maintainers' tests to write
(the classic: asserting your router invokes a registered handler — that
is the framework's test, not yours). When upstream behavior genuinely
surprised you, write one narrow characterization test naming the
assumption. The same boundary applies inside your code: constructors,
getters, constants, and trivial forwarding earn tests only when they
validate, normalize, default, derive, enforce, or cause side effects —
otherwise assert the first consumer-visible result that depends on them.

### Assertions That Cannot Fail

**No self-restating assertions.** If the expected value is a literal written in
the test — or a constant copied out of the module under test — no production
change can make the assertion fail. It passes because the test says the same
thing twice:

```typescript
// ❌ Expected and actual are the same literal
const config: ConversationRuntimeConfig = { modelEntryId: 'x' /* no level */ };
expect(config.reasoningLevel).toBeUndefined();

// ✅ The observed result of code that reads the value
expect(buildRequestOptions(config).thinking).toBeUndefined();
```

Asserting a constant's own value (`expect(DEFAULT_LIMIT).toBe(200_000)`) is the
same tautology wearing a declaration. Lock the decision through the behavior
that depends on it — the default a consumer receives when nothing is set.

### Contract Changes Belong to the Type Checker

A type change is not verified by a runtime assertion; it is a compile-time
contract. The RED is the checker rejecting a value that must never compile, and
the pin is the directive that keeps rejecting it:

```typescript
const custom: ConversationRuntimeConfig = { /* custom model: no level */ };

// @ts-expect-error Custom models carry no reasoning level, and a provider
// model must name a valid one — widening ReasoningLevel must break this line.
const invalid: ConversationRuntimeConfig = { ...custom, reasoningLevel: 'invalid' };
```

- Delete any `expect()` beside it. `expect(invalid).toBeDefined()` restates the
  literal; the file's entire value lives in the typecheck.
- An unused `@ts-expect-error` is an error only where the typecheck actually
  covers the file. Confirm the test file is inside the tsconfig `include`, and
  run the repo's `typecheck` — a runner that strips types proves nothing here.
- A type-only module earns no test file. Constants and pure functions that sit
  beside the types are the real behaviors; test them where they live.

### Data Tables: Schema Before Test

Presets, catalogs, and lookup tables carry invariants — URLs are https, lists
are non-empty, values stay inside their enum. A test that loops the table and
re-asserts those rules is a second copy of them: it drifts from the schema the
app should be enforcing on load anyway.

```typescript
// ❌ Validation re-implemented in the suite; the app still trusts the data
for (const p of PROVIDER_PRESETS) expect(p.baseUrl).toMatch(/^https:/);

// ✅ Enforced where the data is defined; the type is derived from it
export const PROVIDER_PRESETS: ProviderPreset[] = PresetSchema.array().parse([
  /* ... */
]);
export type ProviderPreset = z.infer<typeof PresetSchema>;
```

Comparing a table against a hand-copied version of itself is the worst case:
display order is a decision, changing it is not a bug — the test fires on every
intentional edit and sleeps through every real break.

### Gate Function

```
BEFORE writing the test body:
  Name the production change that would make this test fail.

  Cannot name one            → redesign around an observable behavior
  "The source text changed"  → run the artifact and assert its effects
  Only intentional decisions → change detector; test the behavior
                               that depends on the decision
  "Only the type changed"    → type checker; pin the misuse, delete any expect()
  "Only the data table moved" → schema at the definition, not a test

  Confirm the expected value is derived without the code under test.
  IF it reuses the code's logic or helpers, OR it is a literal you just wrote
  in the test, OR it is copied from a constant in the module:
    Replace it with a hand-checked fixture, or assert the consumer-visible
    result that depends on the value
```

## Principle 2: Exercise the Real Thing

**The mock earns no assertions.** A mock assertion passes when the mock
is present and fails when it is absent — it says nothing about the
component. Assert the real component's behavior; if the mock is what you
are checking, unmock it or delete the assertion.

```typescript
// ✅ Real behavior
expect(screen.getByRole('navigation')).toBeInTheDocument();

// ❌ Mock existence
expect(screen.getByTestId('sidebar-mock')).toBeInTheDocument();
```

**your human partner's correction:** "Are we testing the behavior of a
mock?"

**Mock at the right level.** Learn every side effect of the real method
before replacing it; mock the slow or external operation and keep what
the test depends on real. When unsure, run the test against the real
implementation first and observe what actually needs to happen.

```typescript
// ❌ The mock swallows the config write that duplicate detection reads
vi.mock('ToolCatalog', () => ({
  discoverAndCacheTools: vi.fn().mockResolvedValue(undefined)
}));

// ✅ Mock only the slow server startup; the config write stays real
vi.mock('MCPServerManager');
```

**Make doubles specific.** When arguments, call counts, or ordering are
part of the contract, assert them — a fake that accepts anything verifies
nothing. Give each branch (success, error, malformed) its own fixture or
spy, so the wrong branch cannot satisfy the expectation.

**Mirror real data completely.** Mock the complete structure as it exists
in reality — all documented fields — not just the ones your test reads.
Partial mocks fail silently when downstream code reads an omitted field:
the test passes while integration breaks.

**Production classes carry production methods only.** Cleanup that only
tests need lives in test utilities, never as a `destroy()` on the
production class. Ask: is this method called only from tests? Does this
class own this resource's lifecycle? Wrong answers → test utility.

**Prefer real components over complex mocks.** When mock setup outgrows
the test logic, mocks miss methods the real components have, or tests
break when the mock changes, switch to an integration test with real
components. **your human partner's question:** "Do we need to be using a
mock here?"

### Gate Function

```
BEFORE adding a mock or test helper:
  List the real method's side effects; keep the ones the test
  depends on real — mock the slow/external level below them.

  Mock responses mirror the complete real structure.

  A method only tests call lives in test utilities, not production.

  About to assert on the mock itself?
    Unmock it or delete the assertion.
```

## Tests Ship With the Implementation

The TDD cycle — failing test, minimal implementation, refactor — is what
"complete" means. Ship the tests the behavior needs and only those:
trivial code and human prose earn none, and a test written to satisfy
process costs maintenance forever.

## The Mutation Check

Before finishing, mentally mutate the production code; at least one test
should fail for each realistic mutation:

- Wrong constant or argument
- Wrong branch handler
- Missing state change or side effect
- Empty or default return
- Missing validation for zero, empty, nil, unauthorized, or malformed input

A mutation nothing catches marks the behavior as unprotected — or the
test as tautological.

## Quick Reference

| When you... | Do |
|-------------|-----|
| Write any test | Name the break it catches — a bug, not a decision |
| Build an expected value | Derive it by hand; never with the code under test |
| Expected value is a literal you just wrote | Assert the consumer-visible result instead |
| Verify a type change | Run the typecheck; pin the misuse with `@ts-expect-error` + reason |
| Validate a data table | Runtime schema where the data is defined; derive the type |
| About to copy a suite for a copied module | Collapse the duplication instead |
| Name a test file | Name it after the one module it tests |
| Test a script or document | Run it / pressure-test its consumer; never grep its text |
| Reach for a dependency test | Test your boundary contract, not their documented mechanics |
| Want to assert on a mocked element | Test the real component, or unmock it |
| Are about to mock a method | Learn its side effects; mock the slow/external level |
| Build a mock response | Mirror the real structure completely |
| Need cleanup only tests use | Put it in test utilities |
| Watch mock setup balloon | Switch to an integration test with real components |
| Finish a test file | Run the mutation check |

## Warning Signs

- Setup and assertion share the same object, guaranteeing equality
- The test can fail only through a panic, crash, or missing selector
- The test fails on every intentional change, never on accidental breakage
- Expected values are hidden behind loops, builders, or helpers
- The test greps source text, or asserts a removed symbol stays removed
- The test would still matter if only the framework remained
- The test exists for coverage, checking no side effect or outcome
- An assertion checks a `*-mock` test ID, or fails if you remove the mock
- A method is called only from test files
- Mock setup is more than half the test, or you can't explain why the mock is needed
- Mocking "just to be safe"
- The expected value is the literal declared on the line above
- A `.test.ts` whose only real content is `expectTypeOf` / `@ts-expect-error`
- A schema's rules re-implemented as a loop over the data table
- The same suite exists twice, for two copies of the same module
- A `describe` block testing a module the file is not named after
