// Loaded before the server with --import, beside fixed-clock.mjs: the demo's
// invented readings wander at random, and here they hold still, so two
// pictures of one page can be compared pixel by pixel.
Math.random = () => 0.5;
