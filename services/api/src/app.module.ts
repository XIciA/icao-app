import { VoicePracticeController } from './voice-study/practice.controller';
import { VoicePracticeService } from './voice-study/practice.service';
import { TeachingRecordsService } from './learning-collaboration/teaching-records.service';
import { AdminAuditService } from './admin/admin-audit.service';
import { CollaborationController } from './learning-collaboration/collaboration.controller';
import { CollaborationService } from './learning-collaboration/collaboration.service';
import { CollaborationMediaService } from './learning-collaboration/media.service';
import { VoiceStudyController } from './voice-study/voice-study.controller';
import { VoiceBillingService } from './voice-study/voice-billing.service';
import { VoiceStudyService } from './voice-study/voice-study.service';
import { ProductClicksController } from './product-clicks.controller';
import { WechatMerchantClient } from './commerce/wechat-merchant-client';
import { WechatPayService } from './commerce/wechat-pay.service';
import { WechatPayController, WechatPayNotificationController } from './commerce/wechat-pay.controller';
import { AppContentController } from './app-content/app-content.controller';
import { AppContentService } from './app-content/app-content.service';
import { LegalConsentController } from './app-content/legal-consent.controller';
import { LegalConsentService } from './app-content/legal-consent.service';
import { AiAllowanceService } from './commerce/ai-allowance.service';
import { AiUsageRulesService } from './commerce/ai-usage-rules.service';
import { CommerceRulesController } from './commerce/commerce-rules.controller';
import { Module } from '@nestjs/common';

import { AUTH_VERIFIER } from './auth/auth.types';
import { AccountController } from './account/account.controller';
import { AccountPrivacyController } from './account/account-privacy.controller';
import { AccountService } from './account/account.service';
import { AccountLoginMethodsController } from './account/account-login-methods.controller';
import { AccountLoginMethodsService } from './account/account-login-methods.service';
import { AccountIdentityService } from './account/account-identity.service';
import { AccountDeletionService } from './account/account-deletion.service';
import { AccountPhoneIdentityService } from './account/account-phone-identity.service';
import { AccountDeletionStatusController } from './account/account-deletion-status.controller';
import { ACCOUNT_AUTH_ADMIN, SupabaseAccountAuthAdmin } from './account/account-auth-admin';
import { IdentityDigestService } from './account/identity-digest.service';
import { AppleAuthController } from './auth/apple-auth.controller';
import { AppleAuthService } from './auth/apple-auth.service';
import { APPLE_AUTH_HTTP, FetchAppleAuthHttp } from './auth/apple-auth-http';
import { APPLE_ID_TOKEN_VERIFIER, JoseAppleIdTokenVerifier } from './auth/apple-id-token.verifier';
import { MeController } from './auth/me.controller';
import { PhoneAuthController } from './auth/phone-auth.controller';
import { PhoneAuthService } from './auth/phone-auth.service';
import { PhoneSecurityRetentionService } from './auth/phone-security-retention.service';
import { RecentAuthController } from './auth/recent-auth.controller';
import { RecentAuthService } from './auth/recent-auth.service';
import { RECENT_AUTH_PASSWORD_VERIFIER, SupabaseRecentAuthPasswordVerifier } from './auth/recent-auth-password.verifier';
import { RequireAuthGuard, OptionalAuthGuard } from './auth/require-auth.guard';
import { SessionSecurityService } from './auth/session-security.service';
import { SupabaseAuthVerifier } from './auth/supabase-auth.verifier';
import { AliyunSmsProvider } from './auth/sms/aliyun-sms.provider';
import { SupabaseSmsHookController } from './auth/sms/supabase-sms-hook.controller';
import { SupabaseSmsHookService } from './auth/sms/supabase-sms-hook.service';
import { SmsDeliveryAuthority } from './auth/sms/sms-delivery-authority';
import { WechatAuthController } from './auth/wechat-auth.controller';
import { FetchWechatAuthHttp, WECHAT_AUTH_HTTP } from './auth/wechat-auth-http';
import { WechatAuthService } from './auth/wechat-auth.service';
import { WechatUniversalLinkController } from './wechat-universal-link.controller';
import { API_CONFIG, loadConfig } from './config';
import { DatabaseService } from './database/database.service';
import { HealthController } from './health.controller';
import { QuestionBankController } from './question-bank/question-bank.controller';
import { QuestionBankService } from './question-bank/question-bank.service';
import { ResourceController } from './resource/resource.controller';
import { ResourceService } from './resource/resource.service';
import { ContentAccessService } from './content-access/content-access.service';
import { ContentAccessController } from './content-access/content-access.controller';
import { ContentAccessRetentionService } from './content-access/content-access-retention.service';
import { SyncController } from './sync/sync.controller';
import { SyncService } from './sync/sync.service';
import { AiController } from './ai/ai.controller';
import { DeepSeekReviewProviderService } from './ai/deepseek-review-provider.service';
import { AsrAudioStorageService } from './ai/asr-audio-storage.service';
import { TencentAsrService } from './ai/tencent-asr.service';
import { AiService } from './ai/ai.service';
import { VocabularyController } from './vocabulary/vocabulary.controller';
import { VocabularyService } from './vocabulary/vocabulary.service';
import { VocabularyLiveService } from './vocabulary/vocabulary-live.service';
import { DiscoveryController } from './discovery/discovery.controller';
import { EditorialController } from './editorial/editorial.controller';
import { EditorialService } from './editorial/editorial.service';
import { FeedbackAttachmentStorage } from './feedback/feedback-attachment-storage';
import { FeedbackCleanupService } from './feedback/feedback-cleanup.service';
import { FeedbackController } from './feedback/feedback.controller';
import { FeedbackService } from './feedback/feedback.service';
import { PersistentCommerceBenefitsService } from './commerce/persistent-commerce-benefits.service';
import { AppleNotificationController } from './commerce/apple-notification.controller';
import { AppleNotificationReconciliationService } from './commerce/apple-notification-reconciliation.service';
import { CommerceController } from './commerce/commerce.controller';
import { CommerceService } from './commerce/commerce.service';
import { APPLE_STORE_VERIFIER, configuredAppleStoreVerifier } from './commerce/apple-store-verifier';
import {
  APPLE_STORE_SERVER_API_CLIENT_FACTORY,
  configuredAppleStoreServerApiClientFactory,
} from './commerce/apple-store-server-api-client';
import { AppleStoreServerApiService } from './commerce/apple-store-server-api.service';
import { AppleServerReconciliationService } from './commerce/apple-server-reconciliation.service';

@Module({
  controllers: [VoicePracticeController, CollaborationController, VoiceStudyController, ProductClicksController, WechatPayController, WechatPayNotificationController,AccountLoginMethodsController, LegalConsentController, AppContentController, CommerceRulesController, HealthController, WechatUniversalLinkController, MeController, PhoneAuthController, WechatAuthController, RecentAuthController, AppleAuthController, SupabaseSmsHookController, AccountController, AccountPrivacyController, AccountDeletionStatusController, QuestionBankController, ContentAccessController, ResourceController, DiscoveryController, EditorialController, SyncController, AiController, VocabularyController, FeedbackController, CommerceController, AppleNotificationController],
  providers: [VoiceBillingService, VoicePracticeService, TeachingRecordsService, AdminAuditService, CollaborationService, CollaborationMediaService, VoiceStudyService, WechatMerchantClient, WechatPayService,
    { provide: API_CONFIG, useFactory: () => loadConfig() },
    DatabaseService,
    AppContentService,
    LegalConsentService,
    SupabaseAuthVerifier,
    { provide: AUTH_VERIFIER, useExisting: SupabaseAuthVerifier },
    SessionSecurityService,
    AccountIdentityService,
    IdentityDigestService,
    AiUsageRulesService,
    AiAllowanceService,
    PersistentCommerceBenefitsService,
    { provide: APPLE_STORE_VERIFIER, inject: [API_CONFIG], useFactory: configuredAppleStoreVerifier },
    {
      provide: APPLE_STORE_SERVER_API_CLIENT_FACTORY,
      inject: [API_CONFIG],
      useFactory: configuredAppleStoreServerApiClientFactory,
    },
    AppleStoreServerApiService,
    CommerceService,
    AppleServerReconciliationService,
    AppleNotificationReconciliationService,
    RequireAuthGuard,
    OptionalAuthGuard,
    AliyunSmsProvider,
    SmsDeliveryAuthority,
    SupabaseSmsHookService,
    PhoneAuthService,
    FetchWechatAuthHttp,
    { provide: WECHAT_AUTH_HTTP, useExisting: FetchWechatAuthHttp },
    WechatAuthService,
    PhoneSecurityRetentionService,
    SupabaseRecentAuthPasswordVerifier,
    { provide: RECENT_AUTH_PASSWORD_VERIFIER, useExisting: SupabaseRecentAuthPasswordVerifier },
    RecentAuthService,
    FetchAppleAuthHttp,
    { provide: APPLE_AUTH_HTTP, useExisting: FetchAppleAuthHttp },
    JoseAppleIdTokenVerifier,
    { provide: APPLE_ID_TOKEN_VERIFIER, useExisting: JoseAppleIdTokenVerifier },
    AppleAuthService,
    AccountPhoneIdentityService,
    AccountService,
    AccountLoginMethodsService,
    SupabaseAccountAuthAdmin,
    { provide: ACCOUNT_AUTH_ADMIN, useExisting: SupabaseAccountAuthAdmin },
    AccountDeletionService,
    QuestionBankService,
    ContentAccessService,
    ContentAccessRetentionService,
    ResourceService,
    EditorialService,
    SyncService,
    DeepSeekReviewProviderService,
    AsrAudioStorageService,
    TencentAsrService,
    AiService,
    VocabularyService,
    VocabularyLiveService,
    FeedbackAttachmentStorage,
    FeedbackCleanupService,
    FeedbackService,
  ],
})
export class AppModule {}
