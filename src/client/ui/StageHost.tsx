import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Hand } from '../hand'
import { Stage } from '../scene/Stage'
import type { Layout, Scene } from '../scene/layout'
import type { Session } from '../session'

/** Mounts the 3D stage and gives its children the stage and current layout. */
export function StageHost({ session, hand, scene, quiet, children }: {
  session: Session; hand: Hand | null; scene: Scene; quiet?: boolean; children?: (stage: Stage | null, layout: Layout | null) => ComponentChildren
}) {
  const host = useRef<HTMLDivElement>(null), [stage, setStage] = useState<Stage | null>(null), [layout, setLayout] = useState<Layout | null>(null)
  useLayoutEffect(() => {
    const made = new Stage(host.current!, session, hand, scene, quiet)
    made.onLayout = setLayout
    setStage(made)
    setLayout(made.layout)
    return () => made.dispose()
  }, [session])
  useEffect(() => { stage?.setScene(scene) }, [stage, scene])
  // Panels rendered since the last frame still need their places in the scene.
  useLayoutEffect(() => { stage?.refresh() })
  return <div class="stage" data-scene={scene} ref={host}>{children?.(stage, layout)}</div>
}
