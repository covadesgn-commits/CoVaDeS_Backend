# 📝 Commandes de Test Rapides

## Configuration Initiale

```bash
# 1. Créer le fichier .env (si pas déjà fait)
powershell -ExecutionPolicy Bypass -File setup-and-test.ps1

# 2. Installer les dépendances (si pas déjà fait)
npm install
```

## Démarrage

```bash
# Terminal 1: Démarrer le serveur
npm run dev

# Terminal 2: Tester que le serveur répond
npm run test:simple
```

## Tests avec curl (si disponible)

```bash
# Health check
curl http://localhost:5000/api/health

# Register
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"Test\",\"phone\":\"+221771234568\",\"role\":\"citizen\",\"location\":{\"coordinates\":[-17.4677,14.7167]}}"
```

## Tests avec PowerShell

```powershell
# Health check
Invoke-RestMethod -Uri http://localhost:5000/api/health

# Register
$body = @{
    name = "Test User"
    phone = "+221771234568"
    role = "citizen"
    location = @{
        coordinates = @(-17.4677, 14.7167)
        address = "Dakar"
    }
} | ConvertTo-Json

Invoke-RestMethod -Uri http://localhost:5000/api/auth/register -Method Post -Body $body -ContentType "application/json"

# Verify OTP (remplacer 123456 par l'OTP affiché dans Terminal 1)
$body = @{
    phone = "+221771234568"
    otp = "123456"
} | ConvertTo-Json

$response = Invoke-RestMethod -Uri http://localhost:5000/api/auth/verify-otp -Method Post -Body $body -ContentType "application/json"
$token = $response.data.token

# Get current user
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Uri http://localhost:5000/api/auth/me -Headers $headers
```

## Ordre Recommandé

1. ✅ Démarrer MongoDB
2. ✅ `npm run init` (initialiser la DB)
3. ✅ `npm run dev` (démarrer le serveur - Terminal 1)
4. ✅ `npm run test:simple` (tester - Terminal 2)
5. ✅ Tester register et OTP
6. ✅ Tester login admin
7. ✅ Tester endpoints protégés

