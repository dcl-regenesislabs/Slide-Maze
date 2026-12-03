import { Dir } from './grid'
import { encodeTestPush, MAX_TEST_PUSHES } from '../shared/publication'

// Local playtest transcript. Only the server's replay can authorize publication.
export const testProof = { code:'', proof:'', runningCode:'', runningProof:'', invalid:false }
export function beginTestProof(code:string) {
  testProof.runningCode=code
  resetTestProof(code)
}
export function resetTestProof(code:string) {
  if(testProof.runningCode!==code)return
  testProof.runningProof='';testProof.invalid=false
}
export function recordTestPush(code:string,index:number,dir:Dir,fell:boolean) {
  if(testProof.runningCode!==code||testProof.invalid)return
  if(fell||testProof.runningProof.length>=MAX_TEST_PUSHES*3){testProof.invalid=true;return}
  testProof.runningProof+=encodeTestPush(index,dir)
}
export function finishTestProof(code:string) {
  if(testProof.runningCode===code&&!testProof.invalid&&testProof.runningProof){
    testProof.code=code;testProof.proof=testProof.runningProof
  }
}
export function cancelTestRun(){testProof.runningCode='';testProof.runningProof='';testProof.invalid=false}
export function leaveTestProof(currentCode:string) {
  cancelTestRun()
  if(testProof.code!==currentCode){testProof.code='';testProof.proof=''}
}
