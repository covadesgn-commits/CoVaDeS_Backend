# Script PowerShell pour configurer et tester le backend

Write-Host "Configuration et Test - EcoCollect Backend" -ForegroundColor Cyan
Write-Host ""

# Verifier si .env existe
if (-not (Test-Path .env)) {
    Write-Host "Creation du fichier .env..." -ForegroundColor Yellow
    
    $envContent = @"
# Server Configuration
NODE_ENV=development
PORT=5000

# MongoDB
MONGODB_URI=mongodb://localhost:27017/ecocollect

# JWT
JWT_SECRET=ecocollect_super_secret_jwt_key_change_in_production_2024
JWT_EXPIRE=7d

# Cloudinary (Image Storage) - Optionnel pour les tests
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret

# Orange Money API - Optionnel
ORANGE_MONEY_API_URL=https://api.orange.com/orange-money-webpay
ORANGE_MONEY_MERCHANT_KEY=your_orange_money_key
ORANGE_MONEY_MERCHANT_SECRET=your_orange_money_secret

# MTN Mobile Money API - Optionnel
MTN_MOMO_API_URL=https://sandbox.momodeveloper.mtn.com
MTN_MOMO_SUBSCRIPTION_KEY=your_mtn_subscription_key
MTN_MOMO_API_KEY=your_mtn_api_key
MTN_MOMO_USER_ID=your_mtn_user_id

# Google Maps API - Optionnel
GOOGLE_MAPS_API_KEY=your_google_maps_api_key

# Mapbox API - Optionnel
MAPBOX_ACCESS_TOKEN=your_mapbox_access_token

# OTP Configuration
OTP_EXPIRE_MINUTES=10
OTP_LENGTH=6

# Twilio (SMS OTP) - Optionnel (en dev, OTP est logge)
TWILIO_ACCOUNT_SID=your_twilio_account_sid
TWILIO_AUTH_TOKEN=your_twilio_auth_token
TWILIO_PHONE_NUMBER=your_twilio_phone

# Email Configuration - Optionnel
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_email_password

# Frontend URL (for CORS)
FRONTEND_URL=http://localhost:3000

# Admin Default
ADMIN_PHONE=+221771234567
ADMIN_PASSWORD=admin123
"@
    
    $envContent | Out-File -FilePath .env -Encoding utf8
    Write-Host "Fichier .env cree!" -ForegroundColor Green
} else {
    Write-Host "Fichier .env existe deja" -ForegroundColor Green
}

Write-Host ""
Write-Host "Verification des dependances..." -ForegroundColor Yellow
if (-not (Test-Path node_modules)) {
    Write-Host "ERREUR: node_modules n'existe pas. Executez: npm install" -ForegroundColor Red
    exit 1
}
Write-Host "Dependances installees" -ForegroundColor Green

Write-Host ""
Write-Host "Initialisation de la base de donnees..." -ForegroundColor Yellow
Write-Host "   (Assurez-vous que MongoDB est demarre)" -ForegroundColor Gray
npm run init

Write-Host ""
Write-Host "Configuration terminee!" -ForegroundColor Green
Write-Host ""
Write-Host "Prochaines etapes:" -ForegroundColor Cyan
Write-Host "   1. Demarrer MongoDB (si pas deja fait)" -ForegroundColor White
Write-Host "   2. Dans un terminal, executez: npm run dev" -ForegroundColor White
Write-Host "   3. Dans un autre terminal, executez: npm run test:server" -ForegroundColor White
Write-Host ""
