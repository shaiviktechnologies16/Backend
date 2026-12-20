import { TypeOrmUploadRepository } from "./infrastructure/repositories/typeorm-upload.repository.js";
import { CloudinaryStorageProvider } from "./infrastructure/storage/cloudinary-storage.provider.js";
import { LocalStorageProvider } from "./infrastructure/storage/local-storage.provider.js";
import { UploadValidator } from "./domain/services/upload-validator.js";
import { UploadFileUseCase } from "./application/use-cases/upload-file.use-case.js";
import { UploadLinkUseCase } from "./application/use-cases/upload-link.use-case.js";
import { GetUploadsByPurposeUseCase } from "./application/use-cases/get-uploads-by-purpose.use-case.js";
import { UploadController } from "./presentation/controllers/upload.controller.js";

export const createUploadModule = ({ dataSource }) => {
  const uploadRepository = new TypeOrmUploadRepository(dataSource);

  const uploadValidator = new UploadValidator();

  const storageProvider = new CloudinaryStorageProvider();
  const localStorageProvider = new LocalStorageProvider();

  const uploadFileUseCase = new UploadFileUseCase({
    uploadRepository,
    storageProvider,
    uploadValidator,
  });

  const uploadLinkUseCase = new UploadLinkUseCase({
    uploadRepository,
    uploadValidator,
  });

  const getUploadsByPurposeUseCase = new GetUploadsByPurposeUseCase({
    uploadRepository,
    uploadValidator,
  });

  const uploadController = new UploadController({
    uploadFileUseCase,
    uploadLinkUseCase,
    getUploadsByPurposeUseCase,
    storageProvider,
  });

  return {
    uploadRepository,
    uploadValidator,
    storageProvider,
    localStorageProvider,
    uploadFileUseCase,
    uploadLinkUseCase,
    getUploadsByPurposeUseCase,
    uploadController,
  };
};
