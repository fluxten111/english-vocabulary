// Public settings only. Never put an API key here.
export const contentConfig = Object.freeze({
  "apiBase": "https://vocabulary-dictionary.cjt110801.workers.dev/api",
  "generationEnabled": true,
  "generationRequiresAccessCode": true,
  "automaticQueriesApproved": true,
  "contentRetentionApproved": true,
  "textOnly": true,
  "recalledReviewIds": ["v012-7359f51b5c99e82e421af4102e9ffc4e80f4a71754e2d025c9f5dbbe5e837533", "v012-2754f7b76423ec00431f57e97b61386d808c11aabb238140b8cc4f8cdff0edc8", "v012-2b6dec3ea0b5451188ac333d2ee7c4e576a02bb726f4f17901b8a8a155ba6306", "v012-ed4653e399b54eb7a91ca9af7a8844a2aae2c9d0d1ad282d3ce1e0841ea563f1"],
  "servicePublicKeys": [
    {
      "key_ops": [
        "verify"
      ],
      "ext": true,
      "alg": "Ed25519",
      "kty": "OKP",
      "crv": "Ed25519",
      "x": "qv6YVT_8pKxtfdLqF7aIr-IVhLK80vXVyek5CJVkjOo"
    }
  ]
});

// Existing DeepSeek sentence feedback service remains unchanged.
export const sentenceFeedbackConfig=Object.freeze({apiBase:'https://vocabulary-feedback.cjt110801.workers.dev',enabled:true});
