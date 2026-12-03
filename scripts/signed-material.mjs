import {canonical,contentDigest,checkReviewedContent} from '../content.mjs';
// Only a trusted backend signs records; public verification keys are safe to ship.
// The private key is supplied by the runtime, never stored under the site root.
export async function sealMaterial({content,record},privateKey,publicJwk){
 await checkReviewedContent({normalized:record.normalizedForm},content,[record]);
 const signature=await crypto.subtle.sign('Ed25519',privateKey,new TextEncoder().encode(canonical(record)));
 return {...content,serviceProof:{schema:1,keyId:await contentDigest(publicJwk),record,
  signature:btoa(String.fromCharCode(...new Uint8Array(signature)))}};
}

