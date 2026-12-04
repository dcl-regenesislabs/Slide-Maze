// A Save dialog opened from Publish resumes only after that save is confirmed.
// Back/Close or leaving the editor cancels the continuation.
export class SaveToPublish {
  active=false
  private afterSave:number|null=null

  begin(fromPublish:boolean){
    this.active=fromPublish
    this.afterSave=null
  }
  submitted(confirmedSaves:number){
    if(this.active)this.afterSave=confirmedSaves
  }
  cancel(){this.begin(false)}
  shouldResume(feedback:{confirmedSaves:number;pendingSince:number;kind:string}){
    return this.active&&this.afterSave!==null&&feedback.confirmedSaves>this.afterSave&&
      feedback.pendingSince===0&&feedback.kind==='ok'
  }
}
