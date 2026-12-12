---
name: test-driven-development
description: Use when implementing any feature or bugfix, before writing implementation code
---

# Test-Driven Development (TDD)

## Overview

Write the test first. Watch it fail. Write minimal code to pass.

**Core principle:** If you didn't watch the test fail, you don't know if it tests the right thing.

The verifier changes with the kind of change (see "Three Lanes"); the
requirement to watch it fail first does not.

**Violating the letter of the rules is violating the spirit of the rules.**

## Three Lanes: Pick the Verifier First

Not every change is verified by the test runner. Misclassifying a change is
exactly how honest-looking tests get written that prove nothing. Name the
lane before writing anything:

| Where truth lives | Change type | Verifier |
|-------------------|-------------|----------|
| Runtime output a consumer observes | Behavior change | Test runner — failing test first |
| Compile-time contract: types, generics, discriminated unions, exhaustiveness, optionality, narrowing | Contract change | Type checker (`tsc --noEmit` / the repo's `typecheck`) |
| A visual value (spacing, color, font size, line height, radius) or human-facing copy | Presentation change | Run the app and look at it; keep the suite green. No unit test. |

One question separates them: **if this were wrong, could a reasonable person
file a bug — and would they see it at runtime?** Yes at runtime → behavior.
Yes, but only at compile time → contract. No → presentation.

**Contract lane.** Prove the contract by misuse: write the value that must be
rejected, run the type checker, watch it fail, then pin it with
`@ts-expect-error` (an unused directive is itself an error) and a comment
saying why it must stay rejected. Runtime assertions around a type change are
not evidence — `expect(literal.reasoningLevel).toBeUndefined()` and
`expect(invalidLiteral).toBeDefined()` are tautologies over a literal the test
just wrote. A `*.test.ts` whose only content is `expectTypeOf` /
`@ts-expect-error` is a compile-time test wearing a runtime costume: keep it
as a typecheck-verified contract file (`*.test-d.ts` where the runner supports
a typecheck mode) or fold it into the module's real test, but never pad it
with `expect()` calls so it looks like TDD.

**Type-only modules earn no test file.** A module of pure type aliases has no
runtime behavior to verify. If it also owns constants or a pure function,
those are the behaviors worth a test — and they belong with the runtime module
that owns them, not in a file named after the types.

- Never invent a test that reads source files and greps for CSS declarations,
  config literals, or exact strings just to satisfy the process.
- Recognizing a presentation-only change is a scope decision, not the
  "just this once" rationalization in Red Flags below.
- Presentation changes are exempt by default — do not ask first. Ask only when
  the change also alters behavior (conditional rendering, visibility,
  interaction, data flow); then test that behavior.

## When to Use

**Always:**
- New features
- Bug fixes
- Behavior changes

**Existing suite, not a new test:**
- Refactoring — behavior-preserving by definition. The green suite is the
  safety net and the precondition: no green suite, no refactor. A test written
  for code whose behavior is not changing is testing after the fact.

**Not TDD — presentation only** (see "Three Lanes: Pick the Verifier First"):
- Style values: spacing, color, typography, borders, radii
- Human-facing copy and labels

**Exceptions (ask your human partner):**
- Throwaway prototypes
- Generated code
- External configuration files (YAML, dotenv, JSON the app merely loads) —
  not data tables declared in TypeScript. A preset or catalog in code is
  behavior-adjacent: enforce its invariants with a schema at the definition
  (see [writing-good-tests.md](writing-good-tests.md), "Data Tables") rather
  than with a test that re-checks the literal.

Thinking "skip TDD just this once" on a behavior change? Stop. That's rationalization.

## The Iron Law

```
NO BEHAVIOR CHANGE WITHOUT A FAILING TEST FIRST
```

Presentation-only changes are exempt (see "Three Lanes"); contract changes
are verified by the type checker, not by a test in a `*.test.ts` file.
Everything else: write code before the test? Delete it. Start over.

**No exceptions for behavior changes:**
- Don't keep it as "reference"
- Don't "adapt" it while writing tests
- Don't look at it
- Delete means delete

Implement fresh from tests. Period.

## Red-Green-Refactor

```dot
digraph tdd_cycle {
    rankdir=LR;
    red [label="RED\nWrite failing test", shape=box, style=filled, fillcolor="#ffcccc"];
    verify_red [label="Verify fails\ncorrectly", shape=diamond];
    green [label="GREEN\nMinimal code", shape=box, style=filled, fillcolor="#ccffcc"];
    verify_green [label="Verify passes\nAll green", shape=diamond];
    refactor [label="REFACTOR\nClean up", shape=box, style=filled, fillcolor="#ccccff"];
    next [label="Next", shape=ellipse];

    red -> verify_red;
    verify_red -> green [label="yes"];
    verify_red -> red [label="wrong\nfailure"];
    green -> verify_green;
    verify_green -> refactor [label="yes"];
    verify_green -> green [label="no"];
    refactor -> verify_green [label="stay\ngreen"];
    verify_green -> next;
    next -> red;
}
```

### RED - Write Failing Test

Write one minimal test showing what should happen.

<Good>
```typescript
test('retries failed operations 3 times', async () => {
  let attempts = 0;
  const operation = () => {
    attempts++;
    if (attempts < 3) throw new Error('fail');
    return 'success';
  };

  const result = await retryOperation(operation);

  expect(result).toBe('success');
  expect(attempts).toBe(3);
});
```
Clear name, tests real behavior, one thing
</Good>

<Bad>
```typescript
test('retry works', async () => {
  const mock = jest.fn()
    .mockRejectedValueOnce(new Error())
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce('success');
  await retryOperation(mock);
  expect(mock).toHaveBeenCalledTimes(3);
});
```
Vague name, tests mock not code
</Bad>

**Requirements:**
- One behavior
- Clear name
- Real code (no mocks unless unavoidable)

### Verify RED - Watch It Fail

**MANDATORY. Never skip.**

```bash
pnpm --filter agent test settings-types
```

Use the runner the repo actually ships (`pnpm --filter <pkg> test <pattern>`,
`pytest -k <name>`, `cargo test <name>`) — not a generic command from memory.
For a contract change, RED is the type checker rejecting the misuse; same
rule, watch it fail before pinning it.

Confirm:
- Test fails (not errors)
- Failure message is expected
- Fails because feature missing (not typos)

**Test passes?** You're testing existing behavior. Fix test.

**Test errors?** Fix error, re-run until it fails correctly.

### GREEN - Minimal Code

Write simplest code to pass the test.

<Good>
```typescript
async function retryOperation<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; i < 3; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i === 2) throw e;
    }
  }
  throw new Error('unreachable');
}
```
Just enough to pass
</Good>

<Bad>
```typescript
async function retryOperation<T>(
  fn: () => Promise<T>,
  options?: {
    maxRetries?: number;
    backoff?: 'linear' | 'exponential';
    onRetry?: (attempt: number) => void;
  }
): Promise<T> {
  // YAGNI
}
```
Over-engineered
</Bad>

Don't add features, refactor other code, or "improve" beyond the test.

### Verify GREEN - Watch It Pass

**MANDATORY.**

```bash
pnpm --filter agent test settings-types
```

Confirm:
- Test passes
- Other tests still pass
- Output pristine (no errors, warnings)

**Test fails?** Fix code, not test.

**Other tests fail?** Fix now.

**"Other tests" means the project's suite, not just your file.** A
green run of the test you wrote is not a green suite. Before you call
the change done, run the project's test command (bare `pytest`,
`npm test`, `cargo test` — whatever the repo uses) even when your task
named only one test file. A scope statement in your task bounds the
deliverable, not your verification. Any failure that run shows —
including one you didn't cause — goes in your report by name; a red
test you watched scroll past and didn't mention is a report falsified
by omission.

When the change touched a contract, a green test run is also not a green
change: run the typecheck as well. In a repo with no CI, nothing else will.

### REFACTOR - Clean Up

After green only:
- Remove duplication
- Improve names
- Extract helpers
- Move a constant or pure function out of a type-only module to the module
  that owns its behavior, and point the test at it

Keep tests green. Don't add behavior.

**Duplicated behavior gets one implementation and one test.** When the same
module is copied into a second package, collapse it rather than copying the
suite. Two identical suites prove both copies pass today; they say nothing
about tomorrow, and the drift they hide is the bug you debug twice.

### Repeat

Next failing test for next feature.

## The 30-Second Gate

Before writing any test body, answer:

1. **Which production change makes this test fail?** If the only answer is
   "the source text changed", it is a change detector, not a test. Stop.
2. **Is that change a bug or a deliberate decision?** A test that only
   intentional decisions can fail will fire on every redesign and catch
   nothing.
3. **Where does the expected value come from?** Hand-derive it; never compute
   it with the code under test.
4. **Does the expectation just restate a literal?** If the expected value is
   written in the test, copied from a constant declared in the module, or a
   snapshot of the module's own data table, then no production change can
   fail it. Assert the consumer-visible result that depends on the value.
5. **Is the invariant about a data table?** Presets, catalogs, and config
   tables should carry their invariants as a runtime schema validated where
   the data is defined, with the type derived from that schema — not as a test
   that re-implements the same rules a second time.

Cannot pass all five? Don't write the test — redesign around observable
behavior. Full rules: [writing-good-tests.md](writing-good-tests.md).

## Good Tests

| Quality | Good | Bad |
|---------|------|-----|
| **Minimal** | One thing. "and" in name? Split it. | `test('validates email and domain and whitespace')` |
| **Clear** | Name describes behavior | `test('test1')` |
| **Shows intent** | Demonstrates desired API | Obscures what code should do |
| **Scoped** | One test file, one module under test | A `describe` block for a second module in the same file |

A test file's name is its scope. `settings-types.test.ts` imports
`settings-types` and its fixtures — nothing else. A second module's `describe`
block is a second file; misplaced coverage is how a test outlives the module it
pretends to protect.

Read [writing-good-tests.md](writing-good-tests.md) before deciding whether a test is warranted, and whenever writing or changing one. It covers the rules that keep tests honest:
- Name the production change that would make the test fail — before writing it
- Assert on real behavior, never on mock behavior
- Keep test-only code in test utilities, out of production classes
- Understand a dependency's side effects before mocking it

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "Too simple to test" | Simple code breaks. Test takes 30 seconds. |
| "Types are behavior, so TDD wants a test" | A type is a compile-time contract; its verifier is the type checker. A `*.test.ts` of `expect()` calls on literals tests the literal, not the type. |
| "This module has no logic, so I'll assert its constants" | A constant asserted against itself can only fail when someone edits the line above it. Lock the decision through the behavior that consumes it. |
| "A test per module keeps coverage honest" | Coverage of types and data tables is coverage of declarations. Coverage of behaviors is what catches bugs. |
| "I'll test after" | Tests written after pass immediately — which proves nothing. They may test the wrong thing, test the implementation instead of the behavior, or miss the edge case you forgot. You never watched it fail, so you never proved it can catch the bug. Test-first forces that failure. |
| "Tests after achieve same goals (spirit not ritual)" | Tests-after answer "what does this do?"; tests-first answer "what should this do?" Tests written after are biased by the code you already wrote — you verify the cases you remembered, not the ones you'd have discovered. Coverage without proof the tests work. |
| "Already manually tested" | Manual testing is ad-hoc: no record of what you covered, no way to re-run it when the code changes, easy to forget cases under pressure. "Worked when I tried it" ≠ comprehensive. Automated tests run the same way every time. |
| "Deleting X hours is wasteful" | Sunk cost fallacy — that time is already spent either way. The real choice: rewrite with TDD (high confidence) vs. keep it and bolt tests on after (low confidence, likely bugs). Keeping code you can't trust is the waste. |
| "Keep as reference, write tests first" | You'll adapt it. That's testing after. Delete means delete. |
| "Need to explore first" | Fine. Throw away exploration, start with TDD. |
| "Test hard = design unclear" | Listen to test. Hard to test = hard to use. |
| "TDD will slow me down" | TDD IS the pragmatic path: catches bugs before commit, prevents regressions, lets you refactor without fear. "Pragmatic" shortcuts mean debugging in production — slower, not faster. |
| "Manual test faster" | Manual doesn't prove edge cases. You'll re-test every change. |
| "Existing code has no tests" | You're improving it. Add tests for existing code. |

## Red Flags - STOP and Start Over

- Code before test
- Test after implementation
- Test passes immediately
- Can't explain why test failed
- Tests added "later"
- Rationalizing "just this once"
- "I already manually tested it"
- "Tests after achieve the same purpose"
- "It's about spirit not ritual"
- "Keep as reference" or "adapt existing code"
- "Already spent X hours, deleting is wasteful"
- "TDD is dogmatic, I'm being pragmatic"
- "This is different because..."

**All of these mean: Delete code. Start over with TDD.**

Also stop, but here the test is what gets deleted:

- A `*.test.ts` of `expect()` calls on literals the test itself declared
- A type or config change "covered" by a runtime assertion
- Asserting a constant equals the value it was just declared with
- Asserting a data table equals a hand-copied version of that table
- A `describe` block testing a different module
- "The second copy's suite passes too"
- "At least it's covered" after writing an assertion that cannot fail

## Example: Bug Fix

**Bug:** Empty email accepted

**RED**
```typescript
test('rejects empty email', async () => {
  const result = await submitForm({ email: '' });
  expect(result.error).toBe('Email required');
});
```

**Verify RED**
```bash
$ npm test
FAIL: expected 'Email required', got undefined
```

**GREEN**
```typescript
function submitForm(data: FormData) {
  if (!data.email?.trim()) {
    return { error: 'Email required' };
  }
  // ...
}
```

**Verify GREEN**
```bash
$ npm test
PASS
```

**REFACTOR**
Extract validation for multiple fields if needed.

## Verification Checklist

Before marking work complete:

- [ ] Every behavior change has a test that was watched failing first
- [ ] Every contract change was watched rejected by the type checker, then
      pinned (`@ts-expect-error` with a reason, or a type-level assertion)
- [ ] Presentation changes verified by running the app — no value-locking test
- [ ] No test asserts source text, config literals, or exact copy
- [ ] No assertion whose expected value is a literal written in the test or
      copied from the module under test
- [ ] Each test file targets one module; no `describe` for another module
- [ ] Data tables enforce their invariants with a schema, not a test that
      re-implements them
- [ ] Duplicated behavior collapsed to one implementation and one test
- [ ] Each test failed for expected reason (behavior missing, not typo)
- [ ] Wrote minimal code to pass each test
- [ ] All tests pass, and the typecheck is green
- [ ] Verification used the repo's own commands (test / typecheck / app),
      not a generic one
- [ ] Output pristine (no errors, warnings)
- [ ] Tests use real code (mocks only if unavoidable)
- [ ] Edge cases and errors covered
- [ ] No legitimate change forces edits to multiple existing assertions to stay
      green — if it does, those assertions are change detectors: delete them,
      don't rewrite them

Can't check all boxes? You skipped TDD. Start over.

## When Stuck

| Problem | Solution |
|---------|----------|
| Don't know how to test | Write wished-for API. Write assertion first. Ask your human partner. |
| Test too complicated | Design too complicated. Simplify interface. |
| Must mock everything | Code too coupled. Use dependency injection. |
| Test setup huge | Extract helpers. Still complex? Simplify design. |

## Debugging Integration

Bug found? Write failing test reproducing it. Follow TDD cycle. Test proves fix and prevents regression.

Never fix bugs without a test.

## Final Rule

```
Behavior change   → test exists and failed first
Contract change   → type checker proved the misuse is rejected, then pinned
Presentation change → verified by running it
Otherwise         → not TDD
```

No exceptions for behavior changes without your human partner's permission.
