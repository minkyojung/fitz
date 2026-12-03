import { Component, Fragment, type ReactNode } from "react"

import { LoadError } from "@/components/load-error"

/** A part of the window that keeps what goes wrong while it is drawn to itself: in its place, what went wrong and a way
 *  to draw it again; the rest of the window goes on. React says what it caught in the console, and so in the log.
 *  Not caught here, as by no boundary: what goes wrong in an event handler or after an await — those are told as they
 *  happen (a toast), and reach the log as uncaught. */
export class Boundary extends Component<{ name: string; what: string; children: ReactNode }, { error: Error | null; attempt: number }> {
  state: { error: Error | null; attempt: number } = { error: null, attempt: 0 }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  render() {
    if (this.state.error) {
      return (
        <div data-boundary={this.props.name} className="p-4">
          <LoadError what={this.props.what} error={this.state.error} retry={() => this.setState(({ attempt }) => ({ error: null, attempt: attempt + 1 }))} />
        </div>
      )
    }
    // drawn anew on each attempt: what broke is not kept
    return (
      <Fragment key={this.state.attempt}>
        <Tripwire name={this.props.name} />
        {this.props.children}
      </Fragment>
    )
  }
}

/** For the tests: with `globalThis.fitzBreak` set to a boundary's name, that part breaks as it is drawn. Otherwise nothing. */
function Tripwire({ name }: { name: string }) {
  if ((globalThis as { fitzBreak?: string }).fitzBreak === name) throw new Error(`the ${name} was broken on purpose, by a test`)
  return null
}
