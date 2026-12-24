import { render } from 'preact'
import { FACE_PARTS } from '../src/shared/protocol'
import { Portrait } from '../src/client/ui/Critter'
import { Brilliant } from '../src/client/ui/parts'

/** The number of a character, from its piece, colours, eyes, nose, mouth and eye places. */
const face = (...choices: number[]) => choices.reduceRight((number, choice, i) => number * FACE_PARTS[i] + choice, 0)

render(<main>
  <h1>Bug<em>haus<Brilliant /></em></h1>
  <p>Play bughouse chess online</p>
  <div>{[face(4, 4, 0, 0, 5, 0), face(3, 5, 10, 1, 2, 1), face(5, 1, 0, 0, 1, 0), face(0, 3, 1, 0, 0, 0), face(1, 9, 3, 2, 7, 2)].map(number => <Portrait key={number} face={number} />)}</div>
</main>, document.body)
