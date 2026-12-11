# Alloy A4F Visualizer

An interactive visualizer for [Alloy](https://github.com/AlloyTools/org.alloytools.alloy)
instances and traces, originally developed for
[Alloy4Fun](https://github.com/haslab/Alloy4Fun). It handles layouts, themes,
atom positions, trace navigation and local projection, independently of any
framework, database or Alloy server.

## Try the demo

Requires Node.js 22 or 24:

```sh
npm ci
npm run demo
```

Open <http://localhost:4173> and choose an example or load your own JSON file.
Right-click a node, edge or the canvas to edit its appearance and layout.

## Use in an application

Install from [GitHub](https://github.com/haslab/alloy-a4f-visualizer), using a
specific tag or commit for reproducible builds. Import the component and its
stylesheet:

```js
import { createVisualizer } from 'alloy-a4f-visualizer'
import 'alloy-a4f-visualizer/src/visualizer.css'

const visualizer = createVisualizer(document.getElementById('graph'))
visualizer.setDocument(instanceOrTrace)

// When removing the view:
visualizer.destroy()
```

Mount into an attached element with its own parent container. The stylesheet
provides the default canvas styling and local navigation icons. Your application
supplies instances and optionally saves preferences.

See the [API reference](docs/API.md) for sizing, dark/light appearance,
preferences, methods and framework integration.

## JSON format

Both instances and traces have the same shape:

```json
{
  "states": [{ "types": [], "sets": [], "rels": [] }],
  "loop": -1
}
```

- **Instance:** one state and `loop: -1`.
- **Trace:** one or more states; `loop` is the index to return to after the last.
- Each state contains types, subsets (`sets`) and relation tuples (`rels`).
- Signatures list full membership; fields have `owner` and nested typing
  alternatives. Optional `skolems` are also supported.

The specification and JSON Schema are owned by the independent
[Alloy Instance Format project](https://github.com/haslab/alloy-instance-format)
(version 0.1.0). See its format semantics
and conformance fixtures. The [local examples](demo/examples/) exercise rendering;
the [metamodel example](demo/examples/metamodel.json) was produced by Alloy
Studio's Analysis Server from its `visualization-static.als` test model, using
the Analyzer's metamodel reader. It is rendered as an ordinary instance.
the [API reference](docs/API.md#instance-format) describes consumer integration.
This working candidate targets that format. Existing API/host integrations
must be adapted before updating their pinned visualizer dependency.

## Development

```sh
npm ci
npm run check
```

This runs core, package and browser checks. Browser tests use installed Google
Chrome by default. Alternatively, run `npx playwright install chromium` and
`E2E_CHANNEL=chromium npm run check`.

### Projection integration test

The optional projection test uses the separate
[Alloy Web API](https://github.com/haslab/alloy-web-api), a Java/Quarkus service
that exposes the Alloy library over HTTP. It obtains instances through
`/getInstances` and compares this visualizer's local projection with Alloy's
reference result from `/getProjection`.

Follow the API project's README to build and start it, then run:

```sh
ALLOY_WEB_API_URL=http://localhost:4001 npm run test:projection
```

The API is only needed for this integration test, not for the demo or rendering.
Without `ALLOY_WEB_API_URL`, the ordinary test suite skips this comparison.
The live oracle also needs the producer to emit the shared format;
producer migration is pending and old flat relation typing is not accepted as
public visualizer input.

## Credits and licensing

Source code is licensed under the [MIT License](LICENSE), preserving the
original Alloy4Fun copyright notice.

Rendering uses [Cytoscape.js](https://js.cytoscape.org/). Navigation uses the
official Font Awesome Free 5.6.3 SVG icons by Fonticons, Inc., bundled locally
under CC BY 4.0; see [the third-party notice](LICENSES/FontAwesome-NOTICE.md).
