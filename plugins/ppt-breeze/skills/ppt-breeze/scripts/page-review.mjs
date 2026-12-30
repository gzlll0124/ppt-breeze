import {reviewBrief} from './art-direction.mjs'
import {figureScopeReview} from './figure-evidence.mjs'
import {inPageReview} from './in-page-review.mjs'
import {sequenceReview} from './sequence.mjs'

// Draft and critique must read the same planned nodes and resolved paper.
// An explicit reading task can supersede a generic crop warning, so keep
// the findings from checking that task alongside the scope checks.
export function pageReview(d,plans,paper,spec){
  const {brief,items}=reviewBrief(spec,d,plans)
  const sequence=sequenceReview(d.slides,plans,brief)
  const findings=[...figureScopeReview(d.slides,plans,brief),...inPageReview(d,plans,paper)]
  return {brief,items,sequence,findings}
}
