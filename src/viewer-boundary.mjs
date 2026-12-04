import { Component } from 'react';

// A 3D view that throws while loading or rendering (its chunk failed to load, WebGL is missing, a driver error) takes
// only itself down: React would otherwise unmount the whole board. `onFail` lets the card show its fallback.
export class ViewerBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.warn('A 3D view failed:', error); this.props.onFail?.(error); }
  render() { return this.state.failed ? this.props.fallback ?? null : this.props.children; }
}
