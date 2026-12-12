# Component API

## Mount and load

Use a bundler that resolves npm imports and CSS. The graph
needs an attached parent with a nonzero size. The component stylesheet supplies
a 400px default canvas height; override it in the host if needed.

```html
<div style="height: 500px"><div id="graph"></div></div>
```

```js
import { createVisualizer } from 'alloy-a4f-visualizer'
import 'alloy-a4f-visualizer/src/visualizer.css'

const visualizer = createVisualizer(document.getElementById('graph'), {
  preferences: savedPreferences,
  appearance: 'light',
  traceStates: 1,
  onPreferencesChange(preferences) {
    persistPreferences(preferences)
  }
})
visualizer.setDocument(instanceOrTrace)
```

Navigation uses locally bundled official inline SVG icons. No Font Awesome CSS,
font assets or remote service is needed. Give each visualizer its own parent surface.
Mount only in the browser, and call `destroy()` before removing or reusing its
container. Imports are safe on the server, but mounting requires the DOM.

## Methods

| Method | Purpose |
| --- | --- |
| `setDocument(document, initialIndex?)` | Load a new document and fit it. Trace states share a layout and viewport. Saved positions apply to the first document; replacement documents reset them. Invalid input leaves the previous document intact. |
| `trace.next()`, `trace.previous()`, `trace.setIndex(index)` | Navigate states; the last state follows `loop`. |
| `setTraceStates(count)` | Show this many consecutive trace states in separate panes, starting at the selected state and following the loop. Static instances always display one state. |
| `projection.setProjection({ Person: 'Person$0' })`, `projection.clear()` | Focus an atom for each projected type, or clear projection. |
| `setTheme(theme)` | Apply signature, relation and general settings. |
| `setAppearance('light' \| 'dark')` | Choose foreground/outline colours; the host supplies a matching background. |
| `preferences()`, `capturePositions()` | Read preferences or capture current atom coordinates. |
| `snapshot()` | Read the document, current state, theme, positions and projection. |
| `destroy()` | Release controls, renderer, subscriptions and resize observer. Safe to call twice. |

The host obtains instances and handles persistence and navigation between
separate solver solutions. The component owns theme editing, layouts, positions,
trace-state controls, projection controls, the empty-instance label and the
context menu. Resizing a host pane resizes the renderer without resetting the viewport.

`traceStates` is a positive integer and defaults to `1`. Multiple visible
states use separate graph canvases within the component, with one shared
trace-wide layout and atom-position map. Dragging one copy of an atom updates
its other visible copies. Panning or zooming any state synchronizes the viewport
of every visible state. Each pane displays its state index at the bottom right.
Above a trace, a clickable overview shows its states, loop, and currently visible window.
Advancing through the loop extends the overview; going backward revisits each unrolled position.
The setting is presentation-only and
is not stored in the instance document or theme preferences.

## Preferences

Preferences retain the original Alloy4Fun model-theme fields and add projection assignments:

```js
{ sigSettings, relationSettings, generalSettings, nodePositions, projection: { assignments } }
```

`onPreferencesChange` reports theme and projection edits, completed node drags,
layouts and explicit position captures. The host decides where to store them.
Older preferences without projection remain valid. Derived projected states are
never stored.

## Instance format

The normative JSON Schema, format semantics and conformance fixtures are owned
by [Alloy Instance Format](https://github.com/haslab/alloy-instance-format), not by
this package. The supported contract is version 0.1.0.

Producers supply canonical `states`/`loop` documents with explicit full signature
membership, primitive types with `parent: null | string`, subsets with a
`parents` array, and fields with `owner` and nested typing alternatives:

```js
{ name: 'r', owner: 'X', types: [['A', 'C'], ['B', 'C']], atoms: [['A$0', 'C$0']] }
```

Each signature name is unique in its state. A field's alternatives stay grouped
in the input; field names may be overloaded across owners. Optional `skolems`
carry typing alternatives and tuples without a field owner. Repeated skolem
names, including identical independent records, are preserved. Unary skolems render
as atom labels; higher-arity skolems use the existing relation rendering. Optional
metadata is preserved without adding validation constraints. See the [rendering examples](../demo/examples/).

Only top-level, non-mutable types are projectable, matching the Alloy GUI.
The input adapter lowers full membership and union alternatives to the extracted
renderer's existing typed variants, with one node per atom at its deepest
primitive type. `projectInstance` returns this private rendering representation, not a document for interchange or persistence.

Public document loading checks the basic shape needed by the renderer and copies
the input without mutating it. Full structural and semantic validation belongs
to the independent Alloy Instance Format project.

Import the stylesheet using
`alloy-a4f-visualizer/src/visualizer.css`; this physical path also works with Meteor.
Low-level graph,
renderer, style, interaction and theme helpers are exported for custom hosts;
see [src/index.js](../src/index.js).
