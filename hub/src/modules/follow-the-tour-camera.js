// The camera for Follow the Tour: what to frame, and how to get there.
//
// While the tour plays, the camera rides with it. It frames the last few stops and the next few,
// so it is close on one city while the band stays in one city, widens when a tour heads out, and
// pulls back as far as the whole world for a trip abroad, a few shows before the band leaves.
// Stopped, it frames one whole year. Either way it never cuts: it is a critically damped spring
// on the frame's centre and on the log of its width, so a zoom moves at one steady rate on
// screen and a new target bends the move instead of restarting it.
(function () {
  const BASE = HUB.tourMapBase;
  const ASPECT = 1.8;        // the camera's width to height, so a frame is never a slit
  const MIN_W = 15;          // the closest the camera goes, in map units: a city and its neighbours
  const BEHIND = 3;          // stops already played that the riding camera keeps in frame
  const AHEAD = 8;           // stops still to come that it makes room for
  const WEST = -BASE.W / 2;  // how far left of the map the camera may look: the stage draws the world again there
  const SMOOTH = 1.15;       // seconds the spring takes, near enough, to settle on a new frame
  // The part of the stage the overlays leave clear, as fractions of it: the stops are framed
  // inside this, not under the year, the totals or the transport.
  const SAFE = Object.freeze({ left: 0.07, right: 0.07, top: 0.17, bottom: 0.25 });

  // The camera box that holds these points inside the clear part of the stage.
  function frame(points, minW = MIN_W) {
    if (!points.length) return HOME;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of points) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const clearW = 1 - SAFE.left - SAFE.right, clearH = 1 - SAFE.top - SAFE.bottom;
    const w = Math.min(Math.max((x1 - x0) / clearW, ((y1 - y0) / clearH) * ASPECT, minW), BASE.W);
    const h = Math.min(w / ASPECT, BASE.H);
    const x = (x0 + x1) / 2 - w * (SAFE.left + clearW / 2), y = (y0 + y1) / 2 - h * (SAFE.top + clearH / 2);
    return [HUB.clamp(x, WEST, BASE.W - w), HUB.clamp(y, 0, BASE.H - h), w, h];
  }

  // The contiguous United States, which is where the view rests.
  const HOME = (() => {
    const [ax, ay] = BASE.project(-125, 49), [bx, by] = BASE.project(-66, 25);
    return frame([{ x: ax, y: ay }, { x: bx, y: by }]);
  })();

  // The riding frame at stop `g` of the line.
  function ride(flat, g) {
    const from = Math.max(0, g - BEHIND), to = Math.min(flat.length - 1, g + AHEAD);
    const near = [];
    for (let k = from; k <= to; k++) if (flat[k]) near.push(flat[k]);
    return frame(near);
  }

  const toState = (box) => [box[0] + box[2] / 2, box[1] + box[3] / 2, Math.log(box[2])];

  function toBox(state) {
    const w = HUB.clamp(Math.exp(state[2]), 1, BASE.W), h = Math.min(w / ASPECT, BASE.H);
    return [HUB.clamp(state[0] - w / 2, WEST, BASE.W - w), HUB.clamp(state[1] - h / 2, 0, BASE.H - h), w, h];
  }

  // A camera at rest on a box.
  const rest = (box) => Object.freeze({ at: toState(box), speed: [0, 0, 0], box });

  // One step of the spring toward `to`, `dt` seconds on. Returns a new camera.
  function ease(cam, to, dt) {
    const aim = toState(to), omega = 2 / SMOOTH, x = omega * dt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const at = [], speed = [];
    for (let k = 0; k < 3; k++) {
      const gap = cam.at[k] - aim[k], push = (cam.speed[k] + omega * gap) * dt;
      speed.push((cam.speed[k] - omega * push) * decay);
      at.push(aim[k] + (gap + push) * decay);
    }
    return Object.freeze({ at, speed, box: toBox(at) });
  }

  // True once the camera is on the box, to within a fraction of a pixel.
  function arrived(cam, to) {
    const aim = toState(to), w = to[2];
    return Math.abs(cam.at[0] - aim[0]) < w * 4e-4 && Math.abs(cam.at[1] - aim[1]) < w * 4e-4 && Math.abs(cam.at[2] - aim[2]) < 4e-4
      && cam.speed.every((s, k) => Math.abs(s) < (k < 2 ? w * 4e-4 : 4e-4));
  }

  HUB.tourCamera = Object.freeze({ ASPECT, HOME, SAFE, frame, ride, rest, ease, arrived });
})();
