// Shared bounded cooldown for community reads, votes and publication.
export function allow(map:Map<string,number>,key:string,interval:number,now=Date.now()){
  const previous=map.get(key)
  if(previous!==undefined&&now-previous<interval)return false
  map.set(key,now)
  if(map.size>2000)for(const [address,at] of map)if(now-at>60_000)map.delete(address)
  return true
}
