# Gauge v0.1

Elara's side project: a one-page base builder, made to find a light, unchanging core for a strategy game. Open the HTML file in a browser. It needs nothing else.

- **The core** is plain data plus rules on a 52 × 52 grid. It never touches the screen.
- **One door:** orders such as `PLACE_NODE` and `REMOVE_NODE` go in, and events such as `NODE_PLACED` and `COMMAND_REJECTED` come out.
- **Two looks** draw the same core: an isometric view and a text view.
- **It repeats exactly.** In a test without a browser, the same seed and orders gave the same world every time.

It has no enemy, no damage and no order to move things yet.

One idea, unconfirmed: click a place on the map, play that scene in Gauge, and hand the result back as a proposal. The sketchbook works it through with the road behind Perekop in 142.
