"use client"

import { Component, type ReactNode } from "react"

interface GlobeBoundaryProps {
  onError: () => void
  children: ReactNode
}

// Catches the 3D globe failing to start (a browser can report WebGL and still refuse a
// renderer), so the page can show the flat map instead of crashing
export class GlobeBoundary extends Component<GlobeBoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error("3D globe failed, switching to the flat map:", error)
    this.props.onError()
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}
