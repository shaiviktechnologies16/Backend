import { AppError } from "../../../../common/errors/AppError.js";
import envConfig from "../../../../config/env.config.js";

export class ConnectPlatformWhatsappConnectionUseCase {
  constructor({
    platformWhatsappConnectionRepository,
    platformEvolutionWhatsappProvider,
  }) {
    this.platformWhatsappConnectionRepository =
      platformWhatsappConnectionRepository;

    this.platformEvolutionWhatsappProvider = platformEvolutionWhatsappProvider;
  }

  async execute({ connectionId }) {
    if (!connectionId) {
      throw new AppError(
        "Platform WhatsApp connection ID is required.",
        400,
        "PLATFORM_WHATSAPP_CONNECTION_ID_REQUIRED",
      );
    }

    const connection =
      await this.platformWhatsappConnectionRepository.findById(connectionId);

    if (!connection) {
      throw new AppError(
        "Platform WhatsApp connection not found.",
        404,
        "PLATFORM_WHATSAPP_CONNECTION_NOT_FOUND",
      );
    }

    if (connection.provider !== "EVOLUTION") {
      throw new AppError(
        "This connection does not use Evolution provider.",
        400,
        "INVALID_WHATSAPP_PROVIDER",
      );
    }

    const instanceName = connection.metadata?.evolution?.instanceName;

    if (!instanceName) {
      throw new AppError(
        "Evolution instance is not configured for this connection.",
        500,
        "EVOLUTION_INSTANCE_NOT_CONFIGURED",
      );
    }

    let existingInstance = null;

    try {
      existingInstance =
        await this.platformEvolutionWhatsappProvider.fetchInstance(instanceName);
    } catch (error) {
      const status = error.response?.status;

      if (status !== 404) {
        throw new AppError(
          error.response?.data?.message ||
            "Could not check the Evolution API instance. Verify the Evolution API URL and API key.",
          502,
          "PLATFORM_WHATSAPP_PROVIDER_UNAVAILABLE",
        );
      }
    }

    // Evolution may return HTTP 200 with an empty array when the requested
    // instance has not been provisioned yet. A successful request alone does
    // not mean the instance exists.
    const instances = Array.isArray(existingInstance)
      ? existingInstance
      : Array.isArray(existingInstance?.data)
        ? existingInstance.data
        : existingInstance
          ? [existingInstance]
          : [];
    const instanceExists = instances.some((item) => {
      const candidate = item?.instance || item;
      return (
        candidate?.instanceName === instanceName ||
        candidate?.name === instanceName
      );
    });

    let createResult = null;
    if (!instanceExists) {
      try {
        createResult = await this.platformEvolutionWhatsappProvider.createInstance({
          instanceName,
          webhookUrl: envConfig.evolution.webhookUrl,
        });
      } catch (error) {
        throw new AppError(
          error.response?.data?.message ||
            "Evolution API could not create the WhatsApp instance. Verify the Evolution API URL and API key.",
          502,
          "PLATFORM_WHATSAPP_INSTANCE_CREATE_FAILED",
        );
      }
    } else if (envConfig.evolution.webhookUrl) {
      // Webhook setup is useful for status updates, but it must not block the
      // QR pairing flow when an Evolution deployment does not support it.
      try {
        await this.platformEvolutionWhatsappProvider.setWebhook(
          instanceName,
          envConfig.evolution.webhookUrl,
        );
      } catch (error) {
        console.warn("[PLATFORM_WHATSAPP_WEBHOOK_SETUP_FAILED]", {
          instanceName,
          status: error.response?.status,
          message: error.response?.data?.message || error.message,
        });
      }
    }

    let evolution =
      createResult?.qrcode ||
      createResult?.qrCode ||
      createResult?.data?.qrcode ||
      null;

    if (!(evolution?.base64 || evolution?.qrCode || evolution?.image)) {
      try {
        evolution = await this.platformEvolutionWhatsappProvider.getQrCode(
          instanceName,
        );
      } catch (error) {
        throw new AppError(
          error.response?.data?.message ||
            "Evolution API could not generate a QR code. Check the provider service and try again.",
          502,
          "PLATFORM_WHATSAPP_QR_GENERATION_FAILED",
        );
      }
    }

    if (evolution?.error) {
      throw new AppError(
        evolution.message || "Evolution could not generate a WhatsApp QR code.",
        502,
        "PLATFORM_WHATSAPP_QR_GENERATION_FAILED",
      );
    }

    const qrBase64 =
      evolution?.base64 ||
      evolution?.qrcode?.base64 ||
      evolution?.qrCode?.base64 ||
      evolution?.image ||
      null;
    const pairingCode = evolution?.pairingCode || evolution?.qrcode?.pairingCode || null;
    const qrCode = evolution?.code || evolution?.qrcode?.code || null;

    if (!qrBase64 && !qrCode && !pairingCode) {
      throw new AppError(
        "Evolution did not return a QR code or pairing code. Check the Evolution API instance and try again.",
        502,
        "PLATFORM_WHATSAPP_QR_CODE_MISSING",
      );
    }

    const updatedConnection =
      await this.platformWhatsappConnectionRepository.update(connection.id, {
        status: "CONNECTING",
      });

    return {
      connection: updatedConnection,
      evolution: {
        instanceName,
        pairingCode,
        code: qrCode,
        base64: qrBase64,
        count: evolution?.count ?? null,
      },
    };
  }
}
