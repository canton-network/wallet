#!/usr/bin/env bash
set -o nounset -o errexit -o pipefail

LEDGER_API="http://127.0.0.1:5003"
NOW="$(date +%s)"
PARTY_HINT="external-party-$NOW"
PARTY_JWT_USER="user-$NOW"
KEY_DIR="keys-$PARTY_HINT/"
PRIVATE_KEY="$KEY_DIR/private-key.der"
PUBLIC_KEY_DER="$KEY_DIR/public-key.der"
ADMIN_SECRET="development-only-secret"
JWT_EXP="$(("$NOW" + 3600))"

cleanup() {
    rm -f \
        "${TMP_ALLOCATE_PARTY_UNSIGNED:-}" \
        "${TMP_PARTY_JWT_UNSIGNED:-}" \
        2>/dev/null || true
}

trap cleanup EXIT

printf 'Waiting for ledger API to be ready...\n'
while ! curl -s "$LEDGER_API/v2/health" > /dev/null; do
    sleep 1
done
printf 'Ledger API is ready\n'

TMP_ALLOCATE_PARTY_UNSIGNED="$(mktemp)"
TMP_PARTY_JWT_UNSIGNED="$(mktemp)"

base64url_encode() {
    base64 | tr '+/' '-_' | tr -d '=\n'
}

ADMIN_JWT_HEADER="$(jq -cn '{alg: "HS256", typ: "JWT"}' | base64url_encode)"
ADMIN_JWT_PAYLOAD="$(
    jq -cn \
        --argjson exp "$JWT_EXP" \
        '{
            aud: "participant1",
            exp: $exp,
            iss: null,
            sub: "operator"
        }' | \
    base64url_encode
)"
ADMIN_JWT_SIGNATURE="$(
    printf '%s' "$ADMIN_JWT_HEADER.$ADMIN_JWT_PAYLOAD" | \
    openssl dgst \
        -sha256 \
        -hmac "$ADMIN_SECRET" \
        -binary | \
    base64url_encode
)"
#ADMIN_JWT="$ADMIN_JWT_HEADER.$ADMIN_JWT_PAYLOAD.$ADMIN_JWT_SIGNATURE"
ADMIN_JWT=$(curl -sS -X POST 'http://127.0.0.1:8889/token' -H 'Content-Type: application/x-www-form-urlencoded' -u 'participant_admin:admin-client-secret' -d 'grant_type=client_credentials' -d 'scope=daml_ledger_api' -d 'audience=https://daml.com/jwt/aud/participant/participant1::1220d44fc1c3ba0b5bdf7b956ee71bc94ebe2d23258dc268fdf0824fbaeff2c61424' | jq -r '.access_token')

printf 'Getting participant ID and synchronizer ID...\n'

PARTICIPANT_ID="$(
    curl --fail-with-body --silent --show-error \
        -H "Authorization: Bearer $ADMIN_JWT" \
        -H "Accept: application/json" \
        "$LEDGER_API/v2/parties/participant-id" | \
    jq -r '.participantId'
)"
SYNCHRONIZER_ID="$(
    curl --fail-with-body --silent --show-error \
        -H "Authorization: Bearer $ADMIN_JWT" \
        -H "Accept: application/json" \
        "$LEDGER_API/v2/state/connected-synchronizers" | \
    jq -r '.connectedSynchronizers[0].synchronizerId'
)"
echo "Participant ID: $PARTICIPANT_ID"
echo "Synchronizer ID: $SYNCHRONIZER_ID"

echo "Generating Ed25519 external-party key..." 1>&2

mkdir -p "$KEY_DIR"
chmod 700 "$KEY_DIR"

openssl genpkey -algorithm Ed25519 -outform DER -out "$PRIVATE_KEY"
chmod 600 "$PRIVATE_KEY"

openssl pkey \
    -in "$PRIVATE_KEY" \
    -inform DER \
    -pubout \
    -outform DER \
    -out "$PUBLIC_KEY_DER" \
    2>/dev/null

echo "Generating external party topology..." 1>&2

GENERATE_TOPOLOGY_REQUEST="$(
    jq -n \
        --arg synchronizer "$SYNCHRONIZER_ID" \
        --arg partyHint "$PARTY_HINT" \
        --arg keyData "$(base64 < "$PUBLIC_KEY_DER" | tr -d '\n')" \
        '{
            synchronizer: $synchronizer,
            partyHint: $partyHint,
            publicKey: {
                format: "CRYPTO_KEY_FORMAT_DER_X509_SUBJECT_PUBLIC_KEY_INFO",
                keyData: $keyData,
                keySpec: "SIGNING_KEY_SPEC_EC_CURVE25519"
            },
            localParticipantObservationOnly: false,
            otherConfirmingParticipantUids: []
        }'
)"

GENERATE_TOPOLOGY_RESPONSE="$(
    curl --fail-with-body --silent --show-error -X POST \
        -H "Authorization: Bearer $ADMIN_JWT" \
        -H "Accept: application/json" \
        -H "Content-Type: application/json" \
        --data-binary "$GENERATE_TOPOLOGY_REQUEST" \
        "$LEDGER_API/v2/parties/external/generate-topology" \
)"


PARTY_ID="$(echo "$GENERATE_TOPOLOGY_RESPONSE" | jq -r '.partyId')"
PUBLIC_KEY_FINGERPRINT="$(echo "$GENERATE_TOPOLOGY_RESPONSE" | jq -r '.publicKeyFingerprint')"
MULTI_HASH="$(echo "$GENERATE_TOPOLOGY_RESPONSE" | jq -r '.multiHash')"

echo "External party: $PARTY_ID"
echo "Public-key fingerprint: $PUBLIC_KEY_FINGERPRINT"

echo "Signing external-party multi-hash..." 1>&2

printf '%s' "$MULTI_HASH" | base64 --decode > "$TMP_ALLOCATE_PARTY_UNSIGNED"
ALLOCATE_PARTY_SIGNATURE="$(
    openssl pkeyutl \
        -sign \
        -rawin \
        -inkey "$PRIVATE_KEY" \
        -keyform DER \
        -in "$TMP_ALLOCATE_PARTY_UNSIGNED" | \
    base64 | \
    tr -d '\n'
)"

ONBOARDING_TRANSACTIONS="$(
    echo "$GENERATE_TOPOLOGY_RESPONSE" | \
    jq '.topologyTransactions | map({ transaction: . })'
)"

ALLOCATE_REQUEST="$(
    jq -n \
        --arg synchronizer "$SYNCHRONIZER_ID" \
        --arg signature "$ALLOCATE_PARTY_SIGNATURE" \
        --arg signedBy "$PUBLIC_KEY_FINGERPRINT" \
        --argjson transactions "$ONBOARDING_TRANSACTIONS" \
        '{
            synchronizer: $synchronizer,
            onboardingTransactions: $transactions,
            multiHashSignatures: [
                {
                    format: "SIGNATURE_FORMAT_CONCAT",
                    signature: $signature,
                    signedBy: $signedBy,
                    signingAlgorithmSpec: "SIGNING_ALGORITHM_SPEC_ED25519"
                }
            ]
        }'
)"

echo "Allocating external party..." 1>&2

ALLOCATE_RESPONSE="$(
    curl --fail-with-body --silent --show-error -X POST \
        -H "Authorization: Bearer $ADMIN_JWT" \
        -H "Accept: application/json" \
        -H "Content-Type: application/json" \
        --data-binary "$ALLOCATE_REQUEST" \
        "$LEDGER_API/v2/parties/external/allocate"
)"

echo "Allocated external party: $(echo "$ALLOCATE_RESPONSE" | jq -r '.partyId')"

#echo "Retrieving JWKS for the party from the public endpoint..." 1>&2
#JWKS="$(curl --fail-with-body --silent --show-error \
#    "$LEDGER_API/v2/jose/jwks/synchronizer/$SYNCHRONIZER_ID/party/$PARTY_ID"
#)"
#JWKS=$(curl -sS -X GET 'http://127.0.0.1:8889/keys' | jq -r '.keys')
#echo "JWKS: $JWKS"

echo "Creating user..." 1>&2

CREATE_USER_REQUEST="$(
    jq -n \
        --arg user "$PARTY_JWT_USER" \
        --arg party "$PARTY_ID" \
        '{
          user: {
            id: $user,
            primaryParty: $party,
            primaryPartyAuthentication: true,
            identityProviderId: ""
          },
          rights: [
            {
              kind: {
                CanActAs: {
                    value: {
                        party: $party
                    }
                }
              }
            }
          ]
        }'
)"

CREATE_USER_RESPONSE="$(
    curl --fail-with-body --silent --show-error -X POST \
        -H "Authorization: Bearer $ADMIN_JWT" \
        -H "Accept: application/json" \
        -H "Content-Type: application/json" \
        --data-binary "$CREATE_USER_REQUEST" \
        "$LEDGER_API/v2/users"
)"

echo "Created user: $(echo "$CREATE_USER_RESPONSE" | jq -r '.user.id')"

echo "Minting Party JWT..." 1>&2

PARTY_JWT_HEADER="$(jq -cn '{alg: "EdDSA", typ: "JWT"}' | base64url_encode)"
PARTY_JWT_PAYLOAD="$(
    jq -cn \
        --arg aud "$PARTICIPANT_ID" \
        --arg sub "$PARTY_ID" \
        --argjson exp "$JWT_EXP" \
        --arg syn "$SYNCHRONIZER_ID" \
        --arg usr "$PARTY_JWT_USER" \
        '{
            aud: $aud,
            exp: $exp,
            iss: $sub,
            sub: $sub,
            "daml.com": {
                syn: $syn,
                usr: $usr
            }
        }' | \
    base64url_encode
)"

printf '%s' "$PARTY_JWT_HEADER.$PARTY_JWT_PAYLOAD" >"$TMP_PARTY_JWT_UNSIGNED"
PARTY_JWT_SIGNATURE="$(
    openssl pkeyutl \
        -sign \
        -rawin \
        -inkey "$PRIVATE_KEY" \
        -keyform DER \
        -in "$TMP_PARTY_JWT_UNSIGNED" | \
        base64url_encode
)"
PARTY_JWT="$PARTY_JWT_HEADER.$PARTY_JWT_PAYLOAD.$PARTY_JWT_SIGNATURE"

echo "Party JWT: $PARTY_JWT" 1>&2
echo "Making a request with the Party JWT..." 1>&2
curl --fail-with-body --silent --show-error \
    -H "Authorization: Bearer $PARTY_JWT" \
    -H "Accept: application/json" \
    "$LEDGER_API/v2/users/$PARTY_JWT_USER"
