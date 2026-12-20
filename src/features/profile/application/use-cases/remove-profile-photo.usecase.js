import { AppError } from "../../../../common/errors/AppError.js";
import { UploadPurpose } from "../../../upload/domain/constants/upload-purpose.js";

export class RemoveProfilePhotoUseCase {
  constructor({
    userRepository,
    uploadRepository,
    storageProvider,
    localStorageProvider,
  }) {
    this.userRepository = userRepository;
    this.uploadRepository = uploadRepository;
    this.storageProvider = storageProvider;
    this.localStorageProvider = localStorageProvider;
  }

  async execute({ userId }) {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new AppError("User not found.", 404, "USER_NOT_FOUND");
    }

    const uploadId = user.profilePhotoUploadId;
    const upload = uploadId
      ? await this.uploadRepository.findById(uploadId)
      : null;

    if (
      upload &&
      upload.purpose === UploadPurpose.PROFILE_PHOTO &&
      upload.uploadedBy === userId &&
      !upload.sourceUrl &&
      upload.storageKey
    ) {
      if (upload.storageProvider === "CLOUDINARY") {
        await this.storageProvider.delete(
          upload.storageKey,
          upload.purpose,
          this.storageProvider.getResourceType(upload),
        );
      } else if (upload.storageProvider === "LOCAL") {
        await this.localStorageProvider.delete(upload.storageKey);
      } else {
        throw new AppError(
          "Profile photo storage provider is not supported.",
          409,
          "PROFILE_PHOTO_STORAGE_UNSUPPORTED",
        );
      }
    }

    user.profilePhotoUploadId = null;
    const updatedUser = await this.userRepository.update(user);

    if (upload && upload.purpose === UploadPurpose.PROFILE_PHOTO) {
      await this.uploadRepository.deleteManaged(upload.id);
    }

    return {
      id: updatedUser.id,
      name: updatedUser.name,
      email: updatedUser.email,
      phone: updatedUser.phone,
      platformRole: updatedUser.platformRole,
      role: updatedUser.role,
      profilePhotoUploadId: null,
      profilePhotoUrl: null,
      createdAt: updatedUser.createdAt,
    };
  }
}
