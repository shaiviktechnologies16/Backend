export class UpdateCompanyProfileDto {
  constructor(payload = {}) {
    this.companyName = payload.companyName;
    this.logo = payload.logo;
    this.coverImage = payload.coverImage;
    this.tagline = payload.tagline;
    this.website = payload.website;
    this.description = payload.description;

    this.email = payload.email;
    this.phone = payload.phone;
    this.alternatePhone = payload.alternatePhone;

    this.street = payload.street;
    this.area = payload.area;
    this.city = payload.city;
    this.state = payload.state;
    this.country = payload.country;
    this.postalCode = payload.postalCode;

    this.industry = payload.industry;
    this.companySize = payload.companySize;
    this.foundedYear = payload.foundedYear;
    this.businessType = payload.businessType;
    this.timezone = payload.timezone;
    this.currency = payload.currency;
    this.language = payload.language;

    this.linkedin = payload.linkedin;
    this.twitter = payload.twitter;
    this.instagram = payload.instagram;
    this.facebook = payload.facebook;
    this.youtube = payload.youtube;

    this.primaryColor = payload.primaryColor;
    this.secondaryColor = payload.secondaryColor;
    this.accentColor = payload.accentColor;
    this.loginHeadlineLine1 = payload.loginHeadlineLine1;
    this.loginHeadlineLine2 = payload.loginHeadlineLine2;
    this.loginHeadlineHighlight = payload.loginHeadlineHighlight;
    this.loginDescription = payload.loginDescription;
    this.loginFeature1Title = payload.loginFeature1Title;
    this.loginFeature1Subtitle = payload.loginFeature1Subtitle;
    this.loginFeature2Title = payload.loginFeature2Title;
    this.loginFeature2Subtitle = payload.loginFeature2Subtitle;
    this.loginFeature3Title = payload.loginFeature3Title;
    this.loginFeature3Subtitle = payload.loginFeature3Subtitle;
    this.loginFeature1Icon = payload.loginFeature1Icon;
    this.loginFeature2Icon = payload.loginFeature2Icon;
    this.loginFeature3Icon = payload.loginFeature3Icon;
    this.loginCopyright = payload.loginCopyright;
  }

  toUpdateObject() {
    const data = {};

    const fields = [
      "companyName",
      "logo",
      "coverImage",
      "tagline",
      "website",
      "description",
      "email",
      "phone",
      "alternatePhone",
      "street",
      "area",
      "city",
      "state",
      "country",
      "postalCode",
      "industry",
      "companySize",
      "foundedYear",
      "businessType",
      "timezone",
      "currency",
      "language",
      "linkedin",
      "twitter",
      "instagram",
      "facebook",
      "youtube",
      "primaryColor",
      "secondaryColor",
      "accentColor",
      "loginHeadlineLine1", "loginHeadlineLine2", "loginHeadlineHighlight",
      "loginDescription", "loginFeature1Title", "loginFeature1Subtitle",
      "loginFeature2Title", "loginFeature2Subtitle", "loginFeature3Title",
      "loginFeature3Subtitle", "loginFeature1Icon", "loginFeature2Icon", "loginFeature3Icon", "loginCopyright",
    ];

    for (const field of fields) {
      if (this[field] !== undefined) {
        data[field] = this[field];
      }
    }

    return data;
  }
}
